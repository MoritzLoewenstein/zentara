import { getRequestEvent, query } from '$app/server';
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { activityBatch } from '#lib/server/activity_sync.ts';
import { activityChanges } from '#lib/server/activity_changes.ts';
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
	for await (const { change } of watch('activities')) {
		// Kit suppresses identical consecutive values, including on repeated imports.
		yield { change, revision: crypto.randomUUID() };
	}
});

export const activities = query(
	z.object({
		after: z.object({ id: z.string(), startedAt: z.iso.datetime().nullable() }).optional(),
		detail: z.string().optional()
	}),
	async ({ after, detail }) => activityBatch(await reader(), after, detail)
);
