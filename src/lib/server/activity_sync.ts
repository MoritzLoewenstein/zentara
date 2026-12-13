import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prisma } from './db';
import type { OAuthProvider } from './oauth_connection';
import polarflow from './polarflow';
import queue from './queue';
import strava from './strava';
import userRecord from './user_record';
import type { Prisma } from '../../../generated/prisma/client';
import type { JsonValue } from '@prisma/client/runtime/client';

export const ACTIVITY_SYNC_JOB = 'activity-history';
export const STRAVA_ACTIVITY_JOB = 'strava-activity';
const POLAR_DELETED_AT = 'polarflow.activities.deletedAt';
export const stravaActivityAspect = z.enum(['create', 'update', 'delete']);
const payloadSchema = z.object({
	userId: z.string(),
	provider: z.literal(['polarflow', 'strava']),
	connection: z.string(),
	until: z.iso.datetime(),
	recent: z.boolean().optional()
});
const stravaPayload = payloadSchema.pick({ userId: true, connection: true }).extend({
	activityId: z.string().regex(/^[1-9]\d{0,18}$/),
	aspect: stravaActivityAspect.default('create')
});

async function connectionKey(
	client: Prisma.TransactionClient,
	userId: string,
	provider: OAuthProvider,
	externalAccountId?: string
) {
	const connection = await client.oAuthConnection.findUnique({
		where: {
			userId_provider: { userId, provider },
			externalAccountId,
			accessToken: { not: null },
			refreshToken: { not: null }
		},
		select: { createdAt: true, externalAccountId: true }
	});
	if (!connection?.externalAccountId) return null;
	return createHash('sha256')
		.update(JSON.stringify([userId, provider, connection.createdAt, connection.externalAccountId]))
		.digest('hex');
}

export async function enqueueActivityHistory(
	userId: string,
	provider: OAuthProvider
): Promise<boolean> {
	const connection = await connectionKey(prisma, userId, provider);
	if (!connection) return false;
	await queue.add(
		ACTIVITY_SYNC_JOB,
		{ userId, provider, connection, until: new Date().toISOString() },
		{ key: connection }
	);
	return true;
}

export async function pollPolarActivities() {
	const accounts = await prisma.oAuthConnection.findMany({
		where: {
			provider: 'polarflow',
			externalAccountId: { not: null },
			accessToken: { not: null },
			refreshToken: { not: null }
		},
		select: { userId: true }
	});
	const until = new Date().toISOString();
	for (const { userId } of accounts) {
		const connection = await connectionKey(prisma, userId, 'polarflow');
		if (!connection) continue;
		// The next poll retries with a fresh window instead of blocking on queue backoff.
		await queue.add(
			ACTIVITY_SYNC_JOB,
			{ userId, provider: 'polarflow', connection, until, recent: true },
			{ key: `${connection}:poll`, attemptsMax: 1 }
		);
	}
}

export async function enqueueStravaActivity(
	athleteId: string,
	activityId: string,
	aspect: z.output<typeof stravaPayload>['aspect']
): Promise<void> {
	const account = await prisma.oAuthConnection.findUnique({
		where: { provider_externalAccountId: { provider: 'strava', externalAccountId: athleteId } },
		select: { userId: true }
	});
	if (!account) return;
	const { userId } = account;
	const connection = await connectionKey(prisma, userId, 'strava', athleteId);
	if (!connection) return;
	// Separate changes must not coalesce with a read already in flight.
	await queue.add(
		STRAVA_ACTIVITY_JOB,
		{ userId, connection, activityId, aspect },
		{ key: `${connection}:${activityId}${aspect === 'create' ? '' : `:${crypto.randomUUID()}`}` }
	);
}

export async function deleteActivityHistory(
	userId: string,
	provider: OAuthProvider
): Promise<number> {
	const integration = provider === 'strava' ? strava : polarflow;
	return prisma.$transaction(async (tx) => {
		const connection = await connectionKey(tx, userId, provider);
		if (connection) {
			await queue.cancel(ACTIVITY_SYNC_JOB, connection, tx);
			await tx.queueJob.deleteMany({
				where: {
					type: provider === 'strava' ? STRAVA_ACTIVITY_JOB : ACTIVITY_SYNC_JOB,
					key: { startsWith: `${connection}:` }
				}
			});
		}
		if (provider === 'polarflow') {
			const value = new Date().toISOString();
			await tx.userOption.upsert({
				where: { userId_key: { userId, key: POLAR_DELETED_AT } },
				create: { userId, key: POLAR_DELETED_AT, value },
				update: { value }
			});
		}
		return userRecord.deleteByType(userId, integration.recordType, tx);
	});
}

const stravaActivity = z.object({
	id: z.number().optional(),
	id_str: z.string().regex(/^\d+$/).optional(),
	start_date: z.string().optional(),
	name: z.string().optional(),
	sport_type: z.string().optional(),
	elapsed_time: z.number().optional(),
	distance: z.number().optional(),
	map: z
		.object({ summary_polyline: z.string().nullish(), polyline: z.string().nullish() })
		.nullish()
});
const polarActivity = z.object({
	identifier: z.object({ id: z.string().min(1) }),
	startTime: z.string().optional(),
	timezoneOffsetMinutes: z.number().nullish(),
	name: z.string().nullish(),
	sport: z.object({ id: z.string() }).nullish(),
	durationMillis: z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).nullish(),
	distanceMeters: z.number().nullish()
});

function startedAt(value?: string, offsetMinutes?: number): string | null {
	if (!value) return null;
	const explicitOffset = /(?:Z|[+-]\d\d:\d\d)$/i.test(value);
	if (!explicitOffset && offsetMinutes === undefined) return null;
	const time = explicitOffset
		? Date.parse(value)
		: Date.parse(`${value}Z`) - (offsetMinutes ?? 0) * 60_000;
	return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function stravaRecord(activity: unknown) {
	// The numeric field may already have lost precision when the string ID is present.
	const data = stravaActivity.parse(activity);
	const id = data.id_str ?? (Number.isSafeInteger(data.id) ? String(data.id) : null);
	if (!id) throw new Error('Missing Strava activity ID');
	return {
		id,
		value: {
			startedAt: startedAt(data.start_date),
			name: data.name ?? null,
			sport: data.sport_type ?? null,
			durationSeconds: data.elapsed_time ?? null,
			distanceMeters: data.distance ?? null,
			routePolyline: data.map?.summary_polyline || data.map?.polyline || null
		}
	};
}

const storedActivity = z.object({
	name: z.string().nullable().default(null),
	durationSeconds: z.number().nullable().default(null),
	startedAt: z.iso.datetime().nullable().default(null),
	routePolyline: z.string().nullable().default(null),
	sport: z.string().nullable().default(null),
	distanceMeters: z.number().nullable().default(null)
});

function sportKey(sport: string) {
	const key = sport.toLowerCase().replace(/[ _-]/g, '');
	const aliases: Record<string, string> = {
		running: 'run',
		cycling: 'ride',
		walking: 'walk',
		swimming: 'swim',
		hiking: 'hike',
		trailrunning: 'trailrun',
		strengthtraining: 'weighttraining'
	};
	return aliases[key] ?? key;
}

function compatible(
	a: z.output<typeof storedActivity>,
	b: z.output<typeof storedActivity>,
	delta: number
) {
	if (a.sport && b.sport && sportKey(a.sport) !== sportKey(b.sport)) return false;
	let corroborated = false;
	if (a.durationSeconds && b.durationSeconds) {
		if (
			Math.abs(a.durationSeconds - b.durationSeconds) >
			Math.max(15, Math.max(a.durationSeconds, b.durationSeconds) * 0.05)
		)
			return false;
		corroborated = true;
	}
	if (a.distanceMeters && b.distanceMeters) {
		if (
			Math.abs(a.distanceMeters - b.distanceMeters) >
			Math.max(100, Math.max(a.distanceMeters, b.distanceMeters) * 0.05)
		)
			return false;
		corroborated = true;
	}
	return delta <= 2_000 || corroborated;
}

export async function getActivities(userId: string) {
	const records = await prisma.userRecord.findMany({
		where: { userId, recordType: { in: [strava.recordType, polarflow.recordType] } },
		select: { id: true, externalId: true, recordType: true, value: true }
	});
	const activities = records
		.flatMap(({ id, externalId, recordType, value }) => {
			const { data } = storedActivity.safeParse(value);
			if (!data) return [];
			const polar = recordType === polarflow.recordType;
			// AccessLink sport IDs are often numeric references, not display names.
			if (polar && data.sport && /^\d+$/.test(data.sport)) data.sport = null;
			return [
				{
					...data,
					id,
					stravaId: polar ? null : externalId,
					polarId: polar ? externalId : null,
					polarRecordId: polar ? id : null
				}
			];
		})
		.sort(
			(a, b) =>
				(b.startedAt ? Date.parse(b.startedAt) : -Infinity) -
				(a.startedAt ? Date.parse(a.startedAt) : -Infinity)
		);

	// Only combine unambiguous pairs. Keep the provider records independent for resync/deletion.
	type Activity = (typeof activities)[number];
	const matches = new Map<Activity, Activity[]>();
	for (const [i, a] of activities.entries()) {
		if (!a.startedAt) break;
		for (let j = i + 1; j < activities.length; j++) {
			const b = activities[j];
			if (!b.startedAt) break;
			const delta = Date.parse(a.startedAt) - Date.parse(b.startedAt);
			if (delta > 60_000) break;
			if (!!a.polarRecordId === !!b.polarRecordId || !compatible(a, b, delta)) continue;
			matches.set(a, [...(matches.get(a) ?? []), b]);
			matches.set(b, [...(matches.get(b) ?? []), a]);
		}
	}
	return activities.flatMap((activity) => {
		const candidates = matches.get(activity);
		if (candidates?.length !== 1 || matches.get(candidates[0])?.length !== 1) return [activity];
		if (activity.polarRecordId) return [];
		const [polar] = candidates;
		return [
			{
				...activity,
				polarId: polar.polarId,
				polarRecordId: polar.id,
				name: activity.name ?? polar.name,
				sport: activity.sport ?? polar.sport,
				distanceMeters: activity.distanceMeters ?? polar.distanceMeters,
				durationSeconds: activity.durationSeconds ?? polar.durationSeconds
			}
		];
	});
}

async function withActivityJob(
	jobId: string,
	userId: string,
	provider: OAuthProvider,
	connection: string,
	write: (tx: Prisma.TransactionClient) => Promise<void>
): Promise<boolean> {
	return prisma.$transaction(async (tx) => {
		// Do not write a response from a cancelled job or a replaced account.
		if (!(await tx.queueJob.findUnique({ where: { id: jobId }, select: { id: true } })))
			return false;
		if ((await connectionKey(tx, userId, provider)) !== connection) return false;
		await write(tx);
		return true;
	});
}

export async function importStravaActivity(payload: JsonValue, jobId: string): Promise<void> {
	const { userId, connection, activityId, aspect } = stravaPayload.parse(payload);
	if ((await connectionKey(prisma, userId, 'strava')) !== connection) return;
	const activity = await strava.fetchActivity(userId, activityId);
	if (aspect === 'delete') {
		// A delayed delete may refer to an activity that has become visible again.
		if (activity !== null) return;
		await withActivityJob(jobId, userId, 'strava', connection, async (tx) => {
			await tx.userRecord.deleteMany({
				where: { userId, recordType: strava.recordType, externalId: activityId }
			});
		});
		return;
	}
	if (activity === null) throw new Error('Strava activity not found');
	const record = stravaRecord(activity);
	if (record.id !== activityId) throw new Error('Unexpected Strava activity ID');
	await withActivityJob(jobId, userId, 'strava', connection, (tx) =>
		userRecord.upsertExternal(userId, strava.recordType, record.id, record.value, tx)
	);
}

export async function importActivityHistory(payload: JsonValue, jobId: string): Promise<void> {
	const { userId, provider, connection, until, recent } = payloadSchema.parse(payload);
	if ((await connectionKey(prisma, userId, provider)) !== connection) return;
	const integration = provider === 'strava' ? strava : polarflow;
	for await (const activities of integration.fetchActivities(userId, new Date(until), recent)) {
		const records = activities.map((activity) => {
			if (provider === 'strava') return stravaRecord(activity);
			const data = polarActivity.parse(activity);
			return {
				id: data.identifier.id,
				value: {
					startedAt: startedAt(data.startTime, data.timezoneOffsetMinutes ?? undefined),
					name: data.name ?? null,
					sport: data.sport?.id ?? null,
					durationSeconds: data.durationMillis == null ? null : data.durationMillis / 1_000,
					distanceMeters: data.distanceMeters ?? null
				}
			};
		});
		const written = await withActivityJob(jobId, userId, provider, connection, async (tx) => {
			let pending = records;
			if (recent) {
				const deleted = await tx.userOption.findUnique({
					where: { userId_key: { userId, key: POLAR_DELETED_AT } }
				});
				const existing = await tx.userRecord.findMany({
					where: {
						userId,
						recordType: integration.recordType,
						externalId: { in: records.map((r) => r.id) }
					},
					select: { externalId: true }
				});
				const known = new Set(existing.map((r) => r.externalId));
				// Only an explicit history import may restore deleted sessions.
				pending = records.filter(
					({ id, value }) =>
						!known.has(id) &&
						(typeof deleted?.value !== 'string' ||
							(value.startedAt && value.startedAt > deleted.value))
				);
			}
			for (const { id, value } of pending) {
				await userRecord.upsertExternal(userId, integration.recordType, id, value, tx);
			}
		});
		if (!written) return;
	}
}
