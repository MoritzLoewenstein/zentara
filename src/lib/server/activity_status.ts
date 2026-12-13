import { z } from 'zod';
import { ACTIVITY_RECORD_TYPE } from '../shared/types';
import {
	ACTIVITY_SYNC_JOB,
	STRAVA_ACTIVITY_JOB,
	connectionKey,
	nextPolarPoll
} from './activity_sync';
import { prisma } from './db';
import { notifyActivityChange } from './activity_changes';
import type { OAuthProvider } from './oauth_connection';
import queue, { type OnFinished } from './queue';
import type { Prisma, QueueJob } from '../../../generated/prisma/client';

const identity = z.object({
	userId: z.string(),
	connection: z.string(),
	provider: z.enum(['polarflow', 'strava']).optional()
});
const result = z.object({
	connection: z.string(),
	outcome: z.enum(['success', 'failed']),
	at: z.iso.datetime(),
	lastSuccess: z.iso.datetime().optional()
});

async function readOutcome(
	tx: Prisma.TransactionClient,
	userId: string,
	key: string,
	connection: string
) {
	const option = await tx.userOption.findUnique({
		where: { userId_key: { userId, key } },
		select: { value: true }
	});
	const last = result.safeParse(option?.value).data;
	if (last?.connection !== connection) return null;
	const { outcome, at } = last;
	return { outcome, at, lastSuccess: outcome === 'success' ? at : last.lastSuccess };
}

export function notifySyncChange(job: QueueJob) {
	const payload = identity.safeParse(job.payload).data;
	if (payload) notifyActivityChange(payload.userId, 'status');
}

export const recordSyncOutcome: OnFinished = async (tx, job, outcome) => {
	if (job.type !== ACTIVITY_SYNC_JOB && job.type !== STRAVA_ACTIVITY_JOB) return;
	const payload = identity.safeParse(job.payload).data;
	if (!payload) return;
	const { userId, connection } = payload;
	const provider = job.type === STRAVA_ACTIVITY_JOB ? 'strava' : payload.provider;
	if (!provider || (await connectionKey(tx, userId, provider)) !== connection) return;
	// A successful poll or webhook must not hide a failed history import.
	const kind = job.key === connection ? 'history' : 'automatic';
	const key = `${provider}.sync.${kind}`;
	const lastSuccess =
		outcome === 'failed' && (await readOutcome(tx, userId, key, connection))?.lastSuccess;
	const value = {
		connection,
		outcome,
		at: new Date().toISOString(),
		...(lastSuccess && { lastSuccess })
	};
	await tx.userOption.upsert({
		where: { userId_key: { userId, key } },
		create: { userId, key, value },
		update: { value }
	});
};

export async function getActivityStatus(userId: string) {
	return prisma.$transaction(async (tx) => {
		async function status(provider: OAuthProvider) {
			const connection = await connectionKey(tx, userId, provider);
			const count = await tx.userRecord.count({
				where: { userId, recordType: ACTIVITY_RECORD_TYPE[provider] }
			});
			async function sync(kind: 'history' | 'automatic') {
				if (!connection) return { pending: null, retryAt: null, last: null, progress: null };
				const history = kind === 'history';
				const job = await tx.queueJob.findFirst({
					where: {
						type: history || provider === 'polarflow' ? ACTIVITY_SYNC_JOB : STRAVA_ACTIVITY_JOB,
						key: history ? connection : { startsWith: `${connection}:` }
					},
					orderBy: { availableAt: 'asc' },
					select: { id: true, availableAt: true }
				});
				const retryAt = job && job.availableAt.getTime() > Date.now() ? job.availableAt : null;
				const running = job && queue.running(job.id);
				return {
					pending: !job ? null : retryAt ? 'retry' : running ? 'running' : 'queued',
					progress: running?.progress ?? null,
					retryAt,
					last: await readOutcome(tx, userId, `${provider}.sync.${kind}`, connection)
				};
			}
			const history = await sync('history');
			const automatic = await sync('automatic');
			const imported = history.last?.lastSuccess;
			const updated = automatic.last?.lastSuccess;
			const lastSuccess =
				updated && (!imported || updated > imported) ? updated : (imported ?? null);
			const nextUpdate = provider === 'polarflow' && connection ? nextPolarPoll : null;
			return { connected: !!connection, count, history, automatic, lastSuccess, nextUpdate };
		}
		return { strava: await status('strava'), polarflow: await status('polarflow') };
	});
}
