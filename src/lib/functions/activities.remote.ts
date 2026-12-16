import { command, getRequestEvent, query } from '$app/server';
import { sports } from '../shared/upload';
import strava from '../server/strava';
import { uploadActivity } from '../server/activity_upload';
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { activityBatch } from '#lib/server/activity_sync.ts';
import { activityChanges, activityRevision } from '#lib/server/activity_changes.ts';
import { getActivityStatus } from '#lib/server/activity_status.ts';
import { getSessionUserInfo } from '#lib/server/session.ts';

// Background reads must not extend an idle session.
async function reader() {
	const session = getRequestEvent().cookies.get('session_id');
	const user = session && (await getSessionUserInfo(session));
	if (!user) error(401, 'Please sign in again');
	return user.id;
}

async function* watch(view: 'status' | 'activities') {
	const { signal } = getRequestEvent().request;
	const userId = await reader();
	for await (const change of activityChanges(userId, view, signal)) {
		if (change !== 'initial' && (await reader()) !== userId) error(401, 'Please sign in again');
		yield { userId, change };
	}
}

export const activityStatus = query.live(async function* () {
	for await (const { userId } of watch('status')) yield await getActivityStatus(userId);
});

export const activityUpdates = query.live(async function* () {
	for await (const { userId, change } of watch('activities')) {
		yield { change, revision: activityRevision(userId) };
	}
});

export const stravaGear = query(async () => strava.gear(await reader()));
export const uploadToStrava = command(
	z.object({ recordId: z.string().min(1), sport: z.enum(sports), gearId: z.string().max(100) }),
	async ({ recordId, sport, gearId }) => uploadActivity(await reader(), recordId, sport, gearId)
);

export const activities = query(
	z.object({
		after: z.object({ id: z.string(), startedAt: z.iso.datetime().nullable() }).optional(),
		detail: z.string().optional()
	}),
	async ({ after, detail }) => activityBatch(await reader(), after, detail)
);
