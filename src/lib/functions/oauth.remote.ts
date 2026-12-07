import { z } from 'zod';
import { command, getRequestEvent } from '$app/server';
import polarflow from '#lib/server/polarflow.ts';
import strava from '#lib/server/strava.ts';
import { error } from '@sveltejs/kit';
import HttpStatusCode from '#lib/shared/HttpStatusCode.ts';
import { getSessionUserInfo, updateSession } from '#lib/server/session.ts';
import { getUnauthorizedData } from '#lib/server/unauthorized.ts';
import { deleteActivityHistory, enqueueActivityHistory } from '#lib/server/activity_sync.ts';

export const resyncActivityHistory = command(
	z.literal(['polarflow', 'strava']),
	async (provider) => {
		const user = await getUser();
		if (!(await enqueueActivityHistory(user.id, provider))) {
			return error(HttpStatusCode.CONFLICT, 'Provider is not connected');
		}
	}
);

export const deleteImportedActivities = command(
	z.literal(['polarflow', 'strava']),
	async (provider) => {
		const user = await getUser();
		return deleteActivityHistory(user.id, provider);
	}
);

export const disconnectProvider = command(z.literal(['polarflow', 'strava']), async (provider) => {
	const user = await getUser();
	if (provider === 'polarflow') {
		const result = polarflow.delete(user.id);
		return result;
	} else if (provider === 'strava') {
		const result = strava.delete(user.id);
		return result;
	} else {
		return error(HttpStatusCode.NOT_IMPLEMENTED);
	}
});

async function getUser() {
	const { cookies, url } = getRequestEvent();
	const session_id = cookies.get('session_id');
	if (!session_id) {
		const data = await getUnauthorizedData(url.searchParams);
		return error(HttpStatusCode.UNAUTHORIZED, { message: 'unauthorized', ...data } as App.Error);
	}

	const user = await getSessionUserInfo(session_id);
	if (!user) {
		const data = await getUnauthorizedData(url.searchParams);
		return error(HttpStatusCode.UNAUTHORIZED, { message: 'unauthorized', ...data } as App.Error);
	}
	await updateSession(session_id);

	return user;
}
