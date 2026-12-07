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
export const stravaActivityAspect = z.enum(['create', 'update', 'delete']);
const payloadSchema = z.object({
	userId: z.string(),
	provider: z.literal(['polarflow', 'strava']),
	connection: z.string(),
	until: z.iso.datetime()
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
			if (provider === 'strava') {
				await tx.queueJob.deleteMany({
					where: { type: STRAVA_ACTIVITY_JOB, key: { startsWith: `${connection}:` } }
				});
			}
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
	timezoneOffsetMinutes: z.number().optional(),
	name: z.string().optional(),
	sport: z.object({ id: z.string() }).optional(),
	durationMillis: z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).optional(),
	distanceMeters: z.number().optional()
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

const storedStravaActivity = z.object({
	startedAt: z.iso.datetime().nullable().default(null),
	routePolyline: z.string().nullable().default(null),
	sport: z.string().nullable().default(null),
	distanceMeters: z.number().nullable().default(null)
});

export async function getStravaActivities(userId: string) {
	const records = await userRecord.getByType(userId, strava.recordType);
	return records
		.flatMap(({ id, value }) => {
			const { data } = storedStravaActivity.safeParse(value);
			return data ? [{ id, ...data }] : [];
		})
		.sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''));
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
	const { userId, provider, connection, until } = payloadSchema.parse(payload);
	if ((await connectionKey(prisma, userId, provider)) !== connection) return;
	const integration = provider === 'strava' ? strava : polarflow;
	for await (const activities of integration.fetchActivities(userId, new Date(until))) {
		const records = activities.map((activity) => {
			if (provider === 'strava') return stravaRecord(activity);
			const data = polarActivity.parse(activity);
			return {
				id: data.identifier.id,
				value: {
					startedAt: startedAt(data.startTime, data.timezoneOffsetMinutes),
					name: data.name ?? null,
					sport: data.sport?.id ?? null,
					durationSeconds: data.durationMillis === undefined ? null : data.durationMillis / 1_000,
					distanceMeters: data.distanceMeters ?? null
				}
			};
		});
		const written = await withActivityJob(jobId, userId, provider, connection, async (tx) => {
			for (const { id, value } of records) {
				await userRecord.upsertExternal(userId, integration.recordType, id, value, tx);
			}
		});
		if (!written) return;
	}
}
