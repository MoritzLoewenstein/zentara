import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/server/db';
import queue from '../src/lib/server/queue';
import { activityChanges, notifyActivityChange } from '../src/lib/server/activity_changes';
import { getActivityStatus, recordSyncOutcome } from '../src/lib/server/activity_status';
import { getOauthConnections } from '../src/lib/server/oauth_connection';
import { uploadActivity } from '../src/lib/server/activity_upload';
import strava from '../src/lib/server/strava';
import { GET, POST } from '../src/routes/api/webhook/strava/+server';
import {
	ACTIVITY_SYNC_JOB,
	POLAR_ROUTES_JOB,
	POLAR_POLL_MS,
	STRAVA_ACTIVITY_JOB,
	activityBatch,
	deleteActivityHistory,
	enqueueActivityHistory,
	enqueueStravaActivity,
	getActivities,
	importActivityHistory,
	importPolarRoutes,
	importStravaActivity,
	pairActivities,
	pollPolarActivities
} from '../src/lib/server/activity_sync';

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('$app/env/private', () => ({
	ORIGIN: 'https://zentara.example.test',
	STRAVA_CLIENT_ID: '42',
	STRAVA_CLIENT_SECRET: 'test-secret',
	POLARFLOW_CLIENT_ID: '',
	POLARFLOW_CLIENT_SECRET: ''
}));

vi.mock('../src/lib/server/db', async () => {
	const { PrismaClient } = await import('../generated/prisma/client');
	const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3');
	const adapter = new PrismaBetterSqlite3({ url: ':memory:' });
	const connect = adapter.connect.bind(adapter);
	adapter.connect = async () => {
		const db = await connect();
		const migrations = new URL('../prisma/migrations/', import.meta.url);
		for (const entry of readdirSync(migrations, { withFileTypes: true }).sort((a, b) =>
			a.name.localeCompare(b.name)
		)) {
			if (entry.isDirectory()) {
				await db.executeScript(
					readFileSync(new URL(`${entry.name}/migration.sql`, migrations), 'utf8')
				);
			}
		}
		return db;
	};
	return { prisma: new PrismaClient({ adapter }) };
});

const retryJob = vi.fn(async (payload: unknown) => {
	throw new Error(`Test failure: ${payload}`);
});
const handlers = {
	[ACTIVITY_SYNC_JOB]: importActivityHistory,
	[POLAR_ROUTES_JOB]: importPolarRoutes,
	[STRAVA_ACTIVITY_JOB]: importStravaActivity,
	'retry-test': retryJob
};

beforeAll(() => {
	vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
});

afterAll(async () => {
	vi.clearAllTimers();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	await prisma.$disconnect();
});

it('isolates live updates by user and view and coalesces bursts without losing a reset', async () => {
	const controller = new AbortController();
	const feed = activityChanges('alice', 'activities', controller.signal);
	const status = activityChanges('alice', 'status', controller.signal);
	expect((await feed.next()).value).toBe('initial');
	expect((await status.next()).value).toBe('initial');
	notifyActivityChange('bob', 'reset');
	notifyActivityChange('alice', 'status');
	expect((await status.next()).value).toBe('status');
	notifyActivityChange('alice', { stravaId: '31' });
	expect((await feed.next()).value).toEqual({ stravaId: '31' });
	notifyActivityChange('alice', 'activities');
	notifyActivityChange('alice', 'reset');
	notifyActivityChange('alice', 'activities');
	expect((await feed.next()).value).toBe('reset');
	const waiting = feed.next();
	controller.abort();
	expect((await waiting).done).toBe(true);
	expect((await status.next()).done).toBe(true);
});

it('logs only safe signature rejection details without changing webhook responses', async () => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	const body = JSON.stringify({
		object_type: 'athlete',
		aspect_type: 'update',
		private_data: 'must-not-appear-in-logs'
	});
	const now = Date.now() / 1000;
	const sign = (timestamp: number, secret = 'test-secret', raw = body) =>
		`t=${timestamp},v1=${createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex')}`;
	const cases = [
		{ header: '', reason: 'missing_or_empty_header', ageSeconds: null },
		{ header: 'untrusted-header-content', reason: 'missing_signature_fields', ageSeconds: null },
		{ header: 't=NaN,v1=untrusted-digest', reason: 'invalid_timestamp', ageSeconds: null },
		{ header: sign(now - 301), reason: 'timestamp_out_of_range', ageSeconds: 301 },
		{ header: sign(now + 301), reason: 'timestamp_out_of_range', ageSeconds: -301 },
		{ header: `t=${now},v1=short`, reason: 'invalid_signature_length', ageSeconds: 0 },
		{ header: sign(now, 'different-secret'), reason: 'digest_mismatch', ageSeconds: 0 },
		{ header: sign(now, 'test-secret', body + ' '), reason: 'digest_mismatch', ageSeconds: 0 }
	];
	const deliver = (header: string | null) => {
		const headers = new Headers({ 'content-type': 'application/json' });
		if (header !== null) headers.set('x-strava-signature', header);
		return POST({
			request: new Request('https://zentara.example.test/api/webhook/strava', {
				method: 'POST',
				headers,
				body
			})
		} as Parameters<typeof POST>[0]);
	};
	try {
		expect((await deliver(null)).status).toBe(404);
		expect(warn.mock.calls).toEqual([
			['strava webhook: missing signature', { headerPresent: false }]
		]);
		for (const { header, reason, ageSeconds } of cases) {
			warn.mockClear();
			expect((await deliver(header)).status).toBe(401);
			// Exact log contents exclude credentials, signature bytes and payload fields.
			expect(warn.mock.calls).toEqual([
				['strava webhook: invalid signature', { reason, headerPresent: true, ageSeconds }]
			]);
		}
		warn.mockClear();
		for (const age of [-300, 0, 300]) {
			expect((await deliver(sign(now - age))).status).toBe(200);
		}
		expect(warn).not.toHaveBeenCalled();
	} finally {
		warn.mockRestore();
	}
});

it.each([
	['1', 'Run'],
	['2', 'Ride'],
	['TRAIL_RUNNING', 'TrailRun'],
	['MOUNTAIN_BIKING', 'MountainBikeRide'],
	['16', ''],
	[null, '']
])(
	'suggests a Strava upload sport for Polar %s without guessing from the title',
	(sport, expected) => {
		const [activity] = pairActivities([
			{
				id: 'polar',
				externalId: 'abc',
				recordType: 'polar.activity.v1',
				value: { sport, name: 'Morning run' }
			}
		]);
		expect(activity.suggestedSport).toBe(expected);
	}
);

it('exports only the selected Polar track in UTC and assigns compatible gear after processing', async () => {
	const userId = 'upload-user';
	const localStart = '2026-11-22T23:59:58';
	const startedAt = '2026-11-22T22:59:58.000Z';
	await prisma.user.create({
		data: { id: userId, email: 'upload@example.test', password: 'test-password' }
	});
	for (const provider of ['polarflow', 'strava'])
		await prisma.oAuthConnection.create({
			data: {
				userId,
				provider,
				externalAccountId: '333',
				externalAccountInfo: { canUpload: true },
				accessToken: 'test',
				refreshToken: 'refresh',
				expiresAt: new Date(Date.now() + 60000)
			}
		});
	const { id } = await prisma.userRecord.create({
		data: {
			userId,
			recordType: 'polar.activity.v1',
			externalId: 'selected',
			value: { localStart, startedAt }
		}
	});
	const requests = vi.fn(async (url: URL, init: RequestInit) => {
		switch (url.pathname) {
			case '/api/v3/athlete':
				return Response.json({ shoes: [{ id: 's1', name: 'Shoes' }] });
			case '/v4/data/training-sessions/list':
				expect(url.searchParams.get('from')).toBe('2026-11-22T00:00:00');
				expect(url.searchParams.getAll('features')).toEqual(['routes', 'samples']);
				return Response.json({
					trainingSessions: [
						{ identifier: { id: 'other' } },
						{
							identifier: { id: 'selected' },
							exercises: [
								{
									startTime: localStart,
									routes: {
										route: {
											startTime: '2026-11-22T23:59:59',
											wayPoints: [
												{ latitude: 52, longitude: 13, elapsedMillis: '0' },
												{ latitude: 52.1, longitude: 13, elapsedMillis: '1000' }
											]
										}
									},
									samples: {
										samples: [
											{ type: 'SPEED', intervalMillis: '1000' },
											{ type: 'HEART_RATE', intervalMillis: '1000', values: [100, 110, 120] }
										]
									}
								}
							]
						}
					]
				});
			case '/api/v3/uploads': {
				const form = init.body as FormData;
				expect(form.get('sport_type')).toBe('Run');
				const xml = await (form.get('file') as File).text();
				expect(xml).toContain('2026-11-22T23:00:00.000Z');
				expect(xml.match(/<gpxtpx:hr>\d+<\/gpxtpx:hr>/g)).toEqual([
					'<gpxtpx:hr>110</gpxtpx:hr>',
					'<gpxtpx:hr>120</gpxtpx:hr>'
				]);
				return Response.json({ id_str: '123' });
			}
			case '/api/v3/uploads/123':
				return Response.json({ activity_id: 44 });
			case '/api/v3/activities/44':
				expect(init.method).toBe('PUT');
				expect(init.body).toBe('{"gear_id":"s1"}');
				return Response.json({ gear_id: 's1' });
			default:
				throw new Error('Unexpected request');
		}
	});
	vi.stubGlobal('fetch', requests);
	try {
		expect((await uploadActivity('other', id, 'Run', 's1')).message).toContain('unpaired');
		expect(requests).not.toHaveBeenCalled();
		expect((await uploadActivity(userId, id, 'Ride', 's1')).message).toContain('available gear');
		const first = uploadActivity(userId, id, 'Run', 's1');
		expect((await uploadActivity(userId, id, 'Run', 's1')).message).toContain(
			'already in progress'
		);
		expect(await first).toEqual({
			id: '44',
			message: 'Uploaded to Strava.'
		});
		expect(requests.mock.calls.filter(([url]) => url.pathname === '/api/v3/uploads')).toHaveLength(
			1
		);
		expect(await prisma.queueJob.findFirst({ where: { type: STRAVA_ACTIVITY_JOB } })).toMatchObject(
			{ payload: { userId, activityId: '44' } }
		);
		await prisma.userRecord.create({
			data: { userId, recordType: 'strava.activity.v1', externalId: '44', value: { startedAt } }
		});
		expect((await uploadActivity(userId, id, 'Run', 's1')).message).toContain('unpaired');
	} finally {
		vi.unstubAllGlobals();
		await prisma.queueJob.deleteMany({ where: { type: STRAVA_ACTIVITY_JOB } });
		await prisma.user.delete({ where: { id: userId } });
	}
});

it('creates, updates and deletes only the matching Strava activity through the webhook queue', async () => {
	const userId = 'webhook-user';
	const athleteId = '9007199254740997';
	const activityId = '9007199254740993';
	await prisma.user.create({
		data: { id: userId, email: 'webhook@example.test', password: 'test-password' }
	});
	await prisma.oAuthConnection.create({
		data: {
			userId,
			provider: 'strava',
			externalAccountId: athleteId,
			accessToken: 'athlete-token',
			refreshToken: 'test-refresh',
			expiresAt: new Date(Date.now() + 60_000)
		}
	});
	const callbackUrl = 'https://zentara.example.test/api/webhook/strava';
	let registered = false;
	let removedOldSubscription = false;
	let name = 'Lunch ride';
	let activityExists = true;
	const activityRequest = vi.fn(async (url: URL, init?: RequestInit) => {
		expect(url.pathname).toBe(`/api/v3/activities/${activityId}`);
		expect(new Headers(init?.headers).get('authorization')).toBe('Bearer athlete-token');
		return activityExists
			? Response.json({
					id_str: activityId,
					name,
					distance: 12345,
					map: { summary_polyline: '', polyline: '??gEgEfEoK' }
				})
			: new Response(null, { status: 404 });
	});
	vi.stubGlobal('fetch', async (input: URL | string, init?: RequestInit) => {
		const url = new URL(input);
		if (url.pathname === '/api/v3/push_subscriptions/98' && init?.method === 'DELETE') {
			removedOldSubscription = true;
			return new Response(null, { status: 204 });
		}
		if (url.pathname !== '/api/v3/push_subscriptions') return activityRequest(url, init);
		if (init?.method !== 'POST') {
			return Response.json([{ id: 98, callback_url: `${callbackUrl}/${'a'.repeat(64)}` }]);
		}
		const form = init.body as URLSearchParams;
		expect(form.get('callback_url')).toBe(callbackUrl);
		const callback = new URL(callbackUrl);
		callback.searchParams.set('hub.mode', 'subscribe');
		callback.searchParams.set('hub.challenge', 'test-challenge');
		callback.searchParams.set('hub.verify_token', form.get('verify_token')!);
		const response = await GET({ url: callback } as Parameters<typeof GET>[0]);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ 'hub.challenge': 'test-challenge' });
		registered = true;
		return Response.json({ id: 123 });
	});
	await strava.init();
	expect(removedOldSubscription).toBe(true);
	expect(registered).toBe(true);
	const deliver = (
		aspect = 'create',
		owner = athleteId,
		signature?: 'missing' | 'tampered' | 'expired' | 'truncated'
	) => {
		const body = `{"object_type":"activity","aspect_type":"${aspect}","owner_id":${owner},"object_id":${activityId}}`;
		const t = Math.floor(Date.now() / 1000) - (signature === 'expired' ? 301 : 0);
		const digest = createHmac('sha256', 'test-secret').update(`${t}.${body}`).digest('hex');
		const headers = new Headers({ 'content-type': 'application/json' });
		if (signature !== 'missing') {
			headers.set(
				'x-strava-signature',
				`t=${t},v1=${signature === 'truncated' ? digest.slice(0, -1) : digest}`
			);
		}
		return POST({
			request: new Request(callbackUrl, {
				method: 'POST',
				headers,
				body: signature === 'tampered' ? `${body} ` : body
			})
		} as Parameters<typeof POST>[0]);
	};
	expect((await deliver('create', athleteId, 'missing')).status).toBe(404);
	expect((await deliver('create', athleteId, 'tampered')).status).toBe(401);
	expect((await deliver('create', athleteId, 'expired')).status).toBe(401);
	expect((await deliver('create', athleteId, 'truncated')).status).toBe(401);
	expect((await deliver('unsupported')).status).toBe(200);
	expect((await deliver('create', '123')).status).toBe(200);
	expect(await prisma.queueJob.count()).toBe(0);
	expect((await deliver()).status).toBe(200);
	expect((await deliver()).status).toBe(200);
	expect(await prisma.queueJob.count()).toBe(1);
	expect(activityRequest).not.toHaveBeenCalled();

	const records = () => prisma.userRecord.findMany({ where: { userId } });
	queue.start(handlers, recordSyncOutcome);
	await vi.waitFor(async () => {
		expect(await prisma.queueJob.count()).toBe(0);
		expect(await records()).toMatchObject([
			{
				recordType: 'strava.activity.v1',
				externalId: activityId,
				value: { name: 'Lunch ride', distanceMeters: 12345, routePolyline: '??gEgEfEoK' }
			}
		]);
	});
	expect(activityRequest).toHaveBeenCalledTimes(1);
	const [first] = await records();
	name = 'Renamed lunch ride';
	expect((await deliver('update')).status).toBe(200);
	await vi.waitFor(
		async () => {
			expect(await prisma.queueJob.count()).toBe(0);
			expect(await records()).toMatchObject([{ id: first.id, value: { name } }]);
		},
		{ timeout: 3_000 }
	);

	const keep = await prisma.userRecord.create({
		data: { userId, externalId: activityId, recordType: 'polar.activity.v1', value: {} }
	});
	expect((await deliver('delete')).status).toBe(200);
	await vi.waitFor(
		async () => {
			expect(await prisma.queueJob.count()).toBe(0);
			expect(await prisma.userRecord.findUnique({ where: { id: first.id } })).not.toBeNull();
		},
		{ timeout: 3_000 }
	);

	activityExists = false;
	expect((await deliver('delete')).status).toBe(200);
	expect((await deliver('delete')).status).toBe(200);
	await vi.waitFor(
		async () => {
			expect(await prisma.queueJob.count()).toBe(0);
			expect((await records()).map(({ id }) => id)).toEqual([keep.id]);
		},
		{ timeout: 3_000 }
	);
});

it('imports all Strava pages and updates the same activity IDs on a history resync', async () => {
	await prisma.user.create({
		data: { id: 'user-1', email: 'user@example.test', password: 'unused' }
	});
	await prisma.oAuthConnection.create({
		data: {
			userId: 'user-1',
			provider: 'strava',
			externalAccountId: '42',
			accessToken: 'test-token',
			refreshToken: 'test-refresh',
			expiresAt: new Date(Date.now() + 60_000)
		}
	});
	let prefix = 'initial';
	vi.stubGlobal('fetch', async (url: URL) => {
		expect(url.pathname).toBe('/api/v3/athlete/activities');
		expect(url.searchParams.has('after')).toBe(false);
		const page = Number(url.searchParams.get('page'));
		return Response.json(
			page <= 2
				? [
						{
							id: 9007199254740992,
							id_str: `900719925474099${page + 2}`,
							name: `${prefix} ${page}`,
							start_date: '2014-08-01T09:23:00Z',
							start_date_local: page === 1 ? '2014-07-31T23:23:00Z' : undefined,
							location_city: page === 1 ? 'Honolulu' : null,
							map: page === 1 ? { summary_polyline: '??gEgEfEoK' } : { summary_polyline: null }
						}
					]
				: []
		);
	});

	const readActivities = () =>
		prisma.userRecord.findMany({
			where: { userId: 'user-1', recordType: 'strava.activity.v1' },
			orderBy: { externalId: 'asc' }
		});
	const sync = () => enqueueActivityHistory('user-1', 'strava');
	expect(await sync()).toBe(true);
	queue.start(handlers, recordSyncOutcome);
	await vi.waitFor(
		async () => {
			expect(await prisma.queueJob.count()).toBe(0);
			expect((await readActivities()).map((record) => record.externalId)).toEqual([
				'9007199254740993',
				'9007199254740994'
			]);
		},
		{ timeout: 3_000 }
	);
	const initial = await readActivities();
	expect((await getActivityStatus('user-1')).strava).toMatchObject({
		count: 2,
		history: { pending: null, last: { outcome: 'success' } }
	});
	prefix = 'updated';
	expect(await sync()).toBe(true);
	await vi.waitFor(
		async () => {
			expect(await prisma.queueJob.count()).toBe(0);
			const updated = await readActivities();
			expect(updated.map((record) => record.id)).toEqual(initial.map((record) => record.id));
			expect(updated.map((record) => record.value)).toMatchObject([
				{
					name: 'updated 1',
					startedAt: '2014-08-01T09:23:00.000Z',
					localStart: '2014-07-31T23:23:00',
					city: 'Honolulu',
					routePolyline: '??gEgEfEoK'
				},
				{
					name: 'updated 2',
					startedAt: '2014-08-01T09:23:00.000Z',
					localStart: null,
					city: null,
					routePolyline: null
				}
			]);
		},
		{ timeout: 3_000 }
	);
});

it('offers reconnection when Polar tokens have no provider account ID', async () => {
	const userId = 'incomplete';
	await prisma.user.create({
		data: {
			id: userId,
			email: 'incomplete@example.test',
			password: 'test',
			oauthConnections: {
				create: { provider: 'polarflow', accessToken: 'access', refreshToken: 'refresh' }
			}
		}
	});
	expect(await getOauthConnections(userId)).toEqual([]);
	expect((await getActivityStatus(userId)).polarflow.connected).toBe(false);
});

it('polls each connected Polar account once for seven local days across the clock change', async () => {
	vi.setSystemTime(new Date('2026-03-30T22:10:00.123Z'));
	for (const id of ['numeric', 'email', 'pending']) {
		await prisma.user.create({
			data: {
				id,
				email: `${id}@example.test`,
				password: 'test',
				oauthConnections: {
					create: {
						provider: 'polarflow',
						externalAccountId: id === 'numeric' ? '475' : `${id}@example.test`,
						accessToken: id,
						refreshToken: id === 'pending' ? null : 'refresh',
						expiresAt: new Date(Date.now() + 3600000)
					}
				}
			}
		});
	}
	const fetchSessions = vi.fn(async (url: URL, init: RequestInit) => {
		const token = new Headers(init.headers).get('authorization');
		return Response.json({
			trainingSessions: [
				{
					identifier: { id: token === 'Bearer numeric' ? 'session-a' : 'session-b' },
					startTime: '2026-03-25T09:00:00Z'
				}
			]
		});
	});
	vi.stubGlobal('fetch', fetchSessions);
	await pollPolarActivities();
	await pollPolarActivities();
	expect(await prisma.queueJob.count()).toBe(2);
	queue.start(handlers, recordSyncOutcome);
	const drained = () =>
		vi.waitFor(async () => expect(await prisma.queueJob.count()).toBe(0), { timeout: 3000 });
	await drained();
	expect(fetchSessions).toHaveBeenCalledTimes(4);
	for (const [url] of fetchSessions.mock.calls) {
		expect(url.pathname).toBe('/v4/data/training-sessions/list');
		if (url.searchParams.has('features')) {
			expect(url.searchParams.getAll('features')).toEqual(['routes']);
			expect(url.searchParams.get('from')).toBe('2026-03-25T00:00:00');
			expect(url.searchParams.get('to')).toBe('2026-03-26T00:00:00');
			continue;
		}
		expect(url.searchParams.get('from')).toBe('2026-03-24T00:10:00');
		expect(url.searchParams.get('to')).toBe('2026-03-31T00:10:00');
	}
	expect(await getActivities('numeric')).toMatchObject([{ polarId: 'session-a' }]);
	expect((await getActivityStatus('numeric')).polarflow).toMatchObject({
		count: 1,
		nextUpdate: new Date('2026-03-30T22:15:00.123Z'),
		lastSuccess: expect.any(String),
		automatic: { last: { outcome: 'success' } },
		history: { last: null }
	});
	expect(await getActivities('email')).toMatchObject([{ polarId: 'session-b' }]);
	await pollPolarActivities();
	expect(await deleteActivityHistory('numeric', 'polarflow')).toBe(1);
	expect(await prisma.queueJob.count()).toBe(1);
	await pollPolarActivities();
	await drained();
	expect(await getActivities('numeric')).toEqual([]);
	expect(await getActivities('email')).toHaveLength(1);
	expect(fetchSessions.mock.calls.filter(([url]) => url.searchParams.has('features'))).toHaveLength(
		2
	);
});

it('repairs legacy Polar imports, retries missing sessions across midnight and counts only verified routes', async () => {
	const userId = 'legacy-routes';
	await prisma.user.create({
		data: {
			id: userId,
			email: 'legacy@example.test',
			password: 'test',
			oauthConnections: {
				create: {
					provider: 'polarflow',
					externalAccountId: userId,
					accessToken: 'legacy',
					refreshToken: 'refresh',
					expiresAt: new Date(Date.now() + 3600000)
				}
			}
		}
	});
	const records = [
		{ externalId: 'utc', value: { startedAt: '2020-01-01T23:15:00.000Z' } },
		{
			externalId: 'date',
			value: { polarDate: '2020-01-01', startedAt: '2019-12-31T23:10:00.000Z' }
		},
		{ externalId: 'missed', value: { localStart: '2020-01-01T11:00:00', routePolyline: null } },
		{ externalId: 'indoor', value: { localStart: '2020-01-01T12:00:00' } },
		{ externalId: 'cached', value: { localStart: '2018-01-01T12:00:00', routePolyline: 'cached' } }
	];
	await prisma.userRecord.createMany({
		data: records.map((r) => ({ ...r, userId, recordType: 'polar.activity.v1' }))
	});
	const days: string[] = [];
	const session = (id: string, startTime: string) => ({
		identifier: { id },
		startTime,
		exercises: [
			{
				routes: {
					route: {
						wayPoints: [
							{ latitude: 52, longitude: 13 },
							{ latitude: 52.001, longitude: 13.002 }
						]
					}
				}
			}
		]
	});
	vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
		if (
			!url.searchParams.has('features') ||
			new Headers(init.headers).get('authorization') !== 'Bearer legacy'
		)
			return Response.json({ trainingSessions: [] });
		const day = url.searchParams.get('from')!.slice(0, 10);
		days.push(day);
		return Response.json({
			trainingSessions:
				day === '2020-01-02'
					? [session('utc', '2020-01-02T00:15:00')]
					: [
							session('date', '2020-01-01T00:10:00'),
							session('missed', '2020-01-01T11:00:00'),
							{ identifier: { id: 'indoor' } }
						]
		});
	});
	const poll = async () => {
		await pollPolarActivities();
		queue.start(handlers, recordSyncOutcome);
		await vi.waitFor(async () => expect(await prisma.queueJob.count()).toBe(0), { timeout: 3000 });
		return (await getActivityStatus(userId)).polarflow.routes;
	};
	expect(await poll()).toMatchObject({ checked: 4, mapped: 3, retrying: 1 });
	expect(days).toEqual(['2020-01-01']);
	vi.setSystemTime(Date.now() + POLAR_POLL_MS);
	expect(await poll()).toMatchObject({ checked: 5, mapped: 4, retrying: 0 });
	expect(days).toEqual(['2020-01-01', '2020-01-02']);
	expect(await getActivities(userId)).toContainEqual(
		expect.objectContaining({
			polarId: 'utc',
			localStart: '2020-01-02T00:15:00',
			routePolyline: expect.any(String)
		})
	);
});

it('imports an older Polar session across empty windows without skipping or repeating dates', async () => {
	await prisma.user.create({
		data: { id: 'user-2', email: 'polar@example.test', password: 'test-password' }
	});
	await prisma.oAuthConnection.create({
		data: {
			userId: 'user-2',
			provider: 'polarflow',
			externalAccountId: 'polar@example.test',
			accessToken: 'test-token',
			refreshToken: 'test-refresh',
			expiresAt: new Date(Date.now() + 60_000)
		}
	});
	const windows: { from: number; to: number }[] = [];
	const historical = '2015-02-03T00:30:00Z';
	vi.stubGlobal('fetch', async (url: URL) => {
		expect(url.pathname).toBe('/v4/data/training-sessions/list');
		if (url.searchParams.has('features')) {
			expect(url.searchParams.get('from')).toBe('2015-02-03T00:00:00');
			expect(url.searchParams.get('to')).toBe('2015-02-04T00:00:00');
			const wayPoints = [
				{ latitude: 0, longitude: 0 },
				{ latitude: 0.0005, longitude: 0.0005 },
				{ latitude: 0.001, longitude: 0.001 },
				{ latitude: 0, longitude: 0.003 }
			];
			return Response.json({
				trainingSessions: [
					{ identifier: { id: 'other' } },
					{ identifier: { id: 'old-session' }, exercises: [{ routes: { route: { wayPoints } } }] }
				]
			});
		}
		const localTime = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/;
		expect(url.searchParams.get('from')).toMatch(localTime);
		expect(url.searchParams.get('to')).toMatch(localTime);
		const from = Date.parse(url.searchParams.get('from') + 'Z');
		const to = Date.parse(url.searchParams.get('to') + 'Z');
		windows.push({ from, to });
		const found = from <= Date.parse(historical) && Date.parse(historical) < to;
		return Response.json({
			trainingSessions: found
				? [
						{
							identifier: { id: 'old-session' },
							name: 'Old Polar workout',
							startTime: '2015-02-03T00:30:00',
							timezoneOffsetMinutes: 180,
							distanceMeters: null
						}
					]
				: []
		});
	});
	expect(await enqueueActivityHistory('user-2', 'polarflow')).toBe(true);
	queue.start(handlers, recordSyncOutcome);
	await vi.waitFor(
		async () => {
			expect(await prisma.queueJob.count()).toBe(0);
			expect(
				await prisma.userRecord.findMany({
					where: { userId: 'user-2', recordType: 'polar.activity.v1' }
				})
			).toMatchObject([
				{
					externalId: 'old-session',
					value: {
						name: 'Old Polar workout',
						startedAt: '2015-02-02T21:30:00.000Z',
						localStart: '2015-02-03T00:30:00'
					}
				}
			]);
		},
		{ timeout: 3_000 }
	);
	expect(windows.at(-1)?.from).toBe(Date.UTC(2013, 0, 1));
	const [preview] = await getActivities('user-2');
	expect(preview).toMatchObject({ stravaId: null, routePolyline: '??gEgEfEoK' });
	expect(await getActivities('user-2', undefined, preview.id)).toEqual([preview]);
	for (const [i, { from, to }] of windows.entries()) {
		expect(to - from).toBeGreaterThan(0);
		expect(to - from).toBeLessThanOrEqual(90 * 86_400_000);
		const next = windows[i + 1];
		if (next) expect(next.to).toBe(from);
	}

	// A stored account date limits a resync even when every window is empty.
	vi.setSystemTime(new Date('2026-03-30T22:10:00Z'));
	await prisma.oAuthConnection.update({
		where: { userId_provider: { userId: 'user-2', provider: 'polarflow' } },
		data: {
			expiresAt: new Date(Date.now() + 60_000),
			externalAccountInfo: { basicInfo: { created: '2025-12-30T01:00:00+02:00' } }
		}
	});
	windows.length = 0;
	const progress: unknown[] = [];
	const listSessions = globalThis.fetch;
	vi.stubGlobal('fetch', async (url: URL) => {
		progress.push((await getActivityStatus('user-2')).polarflow.history.progress);
		return listSessions(url);
	});
	await enqueueActivityHistory('user-2', 'polarflow');
	await vi.waitFor(async () => expect(await prisma.queueJob.count()).toBe(0), { timeout: 3000 });
	expect(progress).toEqual([
		{ current: 1, total: 2 },
		{ current: 2, total: 2 }
	]);
	expect((await getActivityStatus('user-2')).polarflow.history.progress).toBeNull();
	expect(windows).toHaveLength(2);
	expect(windows[1].from).toBe(Date.UTC(2025, 11, 28, 23));
	expect(windows[1].to).toBe(windows[0].from);
});

it('combines only unique cross-provider matches and keeps activities without routes', async () => {
	const userId = 'overview';
	await prisma.user.create({
		data: { id: userId, email: 'overview@example.test', password: 'test' }
	});
	const run = { startedAt: '2026-03-01T07:00:00.000Z', sport: 'Run', distanceMeters: 5000 };
	const polar = {
		userId,
		recordType: 'polar.activity.v1',
		externalId: 'polar-run',
		value: {
			...run,
			sport: 'RUNNING',
			routePolyline: 'polar-route',
			startedAt: '2026-03-01T07:00:28.000Z',
			localStart: '2026-02-28T23:00:28',
			durationSeconds: 1500
		}
	};
	await prisma.userRecord.createMany({
		data: [
			polar,
			{
				userId,
				recordType: 'strava.activity.v1',
				externalId: '123',
				value: {
					...run,
					localStart: '2026-03-01T08:00:00',
					city: 'Seattle',
					routePolyline: 'route'
				}
			},
			{ ...polar, externalId: 'different', value: { ...run, distanceMeters: 8000 } },
			{ ...polar, externalId: 'unknown', value: { name: 'Indoor' } }
		]
	});
	expect(await getActivities(userId)).toHaveLength(3);
	expect(await getActivities(userId)).toContainEqual(
		expect.objectContaining({
			stravaId: '123',
			polarId: 'polar-run',
			localStart: '2026-02-28T23:00:28',
			city: 'Seattle',
			routePolyline: 'route',
			durationSeconds: 1500
		})
	);
	await prisma.userRecord.updateMany({
		where: { userId, externalId: '123' },
		data: { value: run }
	});
	expect(await getActivities(userId)).toContainEqual(
		expect.objectContaining({ stravaId: '123', routePolyline: 'polar-route' })
	);
	await prisma.userRecord.create({ data: { ...polar, externalId: 'ambiguous' } });
	expect(await getActivities(userId)).toHaveLength(5);
});

it('loads 50 at a time without splitting pairs or skipping tied and undated activities', async () => {
	const userId = 'feed';
	await prisma.user.create({ data: { id: userId, email: 'feed@example.test', password: 'test' } });
	const recordType = 'strava.activity.v1';
	const start = Date.UTC(2026, 1, 1);
	const rows = Array.from({ length: 105 }, (_, i) => ({
		id: `activity-${String(i).padStart(3, '0')}`,
		userId,
		recordType,
		value: {
			startedAt: i >= 103 ? null : new Date(start - Math.floor(i / 3) * 3600000).toISOString()
		}
	}));
	rows[49].value.startedAt = new Date(start - 16.5 * 3600000).toISOString();
	// Local times across the page boundary run opposite to UTC order.
	Object.assign(rows[48].value, { localStart: '2026-01-30T22:00:00' });
	Object.assign(rows[49].value, { localStart: '2026-01-31T21:30:00' });
	await prisma.userRecord.createMany({
		data: [
			...rows,
			{
				id: 'polar-detail',
				userId,
				recordType: 'polar.activity.v1',
				externalId: 'pair',
				value: { startedAt: new Date(start - 16.5 * 3600000 - 1000).toISOString() }
			}
		]
	});
	const first = await activityBatch(userId);
	expect(first.items).toHaveLength(50);
	const second = await activityBatch(userId, first.next!);
	expect(second.items).toHaveLength(50);
	const last = await activityBatch(userId, second.next!);
	expect(last.next).toBeNull();
	const items = [...first.items, ...second.items, ...last.items];
	expect(items.map((a) => a.id).sort()).toEqual(rows.map((r) => r.id));
	expect(items[49].id).toBe(rows[48].id);
	expect(items[50]).toMatchObject({ id: rows[49].id, polarId: 'pair' });
	expect((await activityBatch(userId, undefined, 'polar-detail')).items).toEqual([items[50]]);
});

it('deletes only the requested activity history and ignores a cancelled import response', async () => {
	const userId = 'deleting-user';
	const otherUserId = 'other-user';
	await prisma.user.createMany({
		data: [userId, otherUserId].map((id) => ({ id, email: `${id}@example.test`, password: 'test' }))
	});
	const connection = await prisma.oAuthConnection.create({
		data: {
			userId,
			provider: 'strava',
			externalAccountId: 'deleting-athlete',
			accessToken: 'test-token',
			refreshToken: 'test-refresh',
			expiresAt: new Date(Date.now() + 60_000)
		}
	});
	const recordType = 'strava.activity.v1';
	await prisma.userRecord.createMany({
		data: [
			{ userId, recordType, externalId: '100', value: {} },
			{ userId, recordType: 'polar.activity.v1', externalId: '100', value: {} },
			{ userId: otherUserId, recordType, externalId: '100', value: {} }
		]
	});
	const latePage = Promise.withResolvers<Response>();
	let waitingOnProvider = false;
	let freshSync = false;
	let outcomeBeforeFreshSync: unknown;
	vi.stubGlobal('fetch', async (url: URL) => {
		const page = Number(url.searchParams.get('page'));
		if (freshSync && page === 1)
			outcomeBeforeFreshSync = (await getActivityStatus(userId)).strava?.history.last;
		if (page === 1) return Response.json([{ id: freshSync ? 103 : 101 }]);
		if (page === 2 && !freshSync) {
			waitingOnProvider = true;
			return latePage.promise;
		}
		return Response.json([]);
	});
	const readActivities = () => prisma.userRecord.findMany({ where: { userId, recordType } });
	expect(await enqueueActivityHistory(userId, 'strava')).toBe(true);
	queue.start(handlers, recordSyncOutcome);
	try {
		await vi.waitFor(() => expect(waitingOnProvider).toBe(true), { timeout: 3_000 });
		expect(await deleteActivityHistory(userId, 'strava')).toBe(2);
		expect(await deleteActivityHistory(userId, 'strava')).toBe(0);
		expect(await readActivities()).toEqual([]);
		expect(
			await prisma.userRecord.count({ where: { userId, recordType: 'polar.activity.v1' } })
		).toBe(1);
		expect(await prisma.userRecord.count({ where: { userId: otherUserId, recordType } })).toBe(1);
		expect(
			await prisma.oAuthConnection.findUnique({
				where: { userId_provider: { userId, provider: 'strava' } }
			})
		).toEqual(connection);

		expect((await getActivityStatus(userId)).strava).toMatchObject({
			count: 0,
			history: { pending: null, last: null }
		});
		freshSync = true;
		expect(await enqueueActivityHistory(userId, 'strava')).toBe(true);
	} finally {
		latePage.resolve(Response.json([{ id: 102 }]));
	}
	await vi.waitFor(async () => {
		expect(await prisma.queueJob.count()).toBe(0);
		expect((await readActivities()).map(({ externalId }) => externalId)).toEqual(['103']);
	});
	expect(outcomeBeforeFreshSync).toBeNull();
});

it('reports queued, retry and terminal failure only for the original connection', async () => {
	const userId = 'status-user';
	const account = {
		userId,
		provider: 'strava',
		externalAccountId: '778',
		accessToken: 'test',
		refreshToken: 'test',
		expiresAt: new Date(Date.now() + 3_600_000)
	};
	await prisma.user.create({
		data: { id: userId, email: 'status@example.test', password: 'test' }
	});
	await prisma.oAuthConnection.create({ data: account });
	const status = async () => (await getActivityStatus(userId)).strava;
	const firstPage = Promise.withResolvers<Response>();
	vi.stubGlobal('fetch', () => firstPage.promise);
	const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
	try {
		await enqueueActivityHistory(userId, 'strava');
		expect((await status())?.history).toMatchObject({ pending: 'queued', last: null });
		queue.start(handlers, recordSyncOutcome);
		await vi.waitFor(async () => expect((await status()).history.pending).toBe('running'), {
			timeout: 3000
		});
		firstPage.resolve(Response.json([]));
		await vi.waitFor(async () => expect((await status()).history.pending).toBeNull(), {
			timeout: 3000
		});
		const success = (await status()).lastSuccess;
		expect(success).toEqual(expect.any(String));
		expect(success).toBe((await status()).history.last?.at);
		expect((await status()).nextUpdate).toBeNull();
		vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
		await enqueueActivityHistory(userId, 'strava');
		await prisma.queueJob.updateMany({
			where: { type: ACTIVITY_SYNC_JOB },
			data: { attemptsMax: 2 }
		});
		await vi.waitFor(async () => expect((await status()).history.pending).toBe('retry'), {
			timeout: 3000
		});
		vi.setSystemTime((await status())!.history.retryAt!);
		await vi.waitFor(
			async () =>
				expect((await status())?.history).toMatchObject({
					pending: null,
					last: { outcome: 'failed', at: expect.any(String) }
				}),
			{ timeout: 3000 }
		);
		expect((await status()).lastSuccess).toEqual(success);
		vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
		await enqueueStravaActivity(account.externalAccountId, '42', 'delete');
		await vi.waitFor(async () => expect((await status()).automatic.last?.outcome).toBe('success'), {
			timeout: 3000
		});
		const afterWebhook = await status();
		expect(afterWebhook.lastSuccess).toBe(afterWebhook.automatic.last?.at);
		expect(afterWebhook.lastSuccess).not.toBe(success);
		expect(afterWebhook.history.last?.outcome).toBe('failed');
		await enqueueActivityHistory(userId, 'strava');
		await prisma.oAuthConnection.deleteMany({ where: { userId } });
		await prisma.userRecord.create({
			data: { userId, recordType: 'strava.activity.v1', externalId: '21', value: {} }
		});
		expect(await status()).toMatchObject({
			count: 1,
			lastSuccess: null,
			history: { pending: null, last: null }
		});
		expect(await deleteActivityHistory(userId, 'strava')).toBe(1);
		expect((await status()).count).toBe(0);
		await prisma.oAuthConnection.create({
			data: { ...account, createdAt: new Date(Date.now() + 1_000) }
		});
		expect((await status())?.history).toMatchObject({ pending: null, last: null });
		await vi.waitFor(async () => expect(await prisma.queueJob.count()).toBe(0), { timeout: 3000 });
		expect((await status())?.history.last).toBeNull();
	} finally {
		logs.mockRestore();
	}
});

it('honors each queued job’s attempt limit and waits before retrying', async () => {
	const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
	try {
		await expect(queue.add('retry-test', 'invalid', { attemptsMax: 0 })).rejects.toThrow(
			RangeError
		);
		await queue.add('retry-test', 'once', { attemptsMax: 1 });
		await queue.add('retry-test', 'twice', { key: 'twice', attemptsMax: 2 });
		await queue.add('retry-test', 'duplicate', { key: 'twice', attemptsMax: 5 });
		queue.start(handlers, recordSyncOutcome);

		await vi.waitFor(
			async () => {
				expect(retryJob.mock.calls.map(([payload]) => payload).sort()).toEqual(['once', 'twice']);
				expect(await prisma.queueJob.findMany({ where: { type: 'retry-test' } })).toMatchObject([
					{ attempts: 1, attemptsMax: 2, payload: 'twice' }
				]);
			},
			{ timeout: 3_000 }
		);

		const pending = await prisma.queueJob.findUniqueOrThrow({
			where: { type_key: { type: 'retry-test', key: 'twice' } }
		});
		expect(pending.availableAt.getTime() - Date.now()).toBeGreaterThan(55_000);
		vi.setSystemTime(pending.availableAt.getTime());
		await vi.waitFor(
			async () => {
				expect(await prisma.queueJob.count({ where: { type: 'retry-test' } })).toBe(0);
				expect(retryJob.mock.calls.map(([payload]) => payload).sort()).toEqual([
					'once',
					'twice',
					'twice'
				]);
			},
			{ timeout: 3_000 }
		);
	} finally {
		logs.mockRestore();
	}
});
