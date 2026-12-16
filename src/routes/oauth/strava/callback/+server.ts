import { redirect, error } from '@sveltejs/kit';
import { getCurrentUser } from '#lib/server/session.ts';
import { verifyOauthState } from '#lib/server/oauth_connection.ts';
import strava from '#lib/server/strava.ts';
import type { RequestHandler } from './$types';
import HttpStatusCode from '#lib/shared/HttpStatusCode.ts';
import { enqueueActivityHistory } from '#lib/server/activity_sync.ts';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const user = await getCurrentUser(cookies);
	if (!user) {
		return error(HttpStatusCode.UNAUTHORIZED, { message: 'unauthorized', code: 'unauthorized' });
	}

	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');

	if (!code || !state) {
		return redirect(HttpStatusCode.SEE_OTHER, '/?oauth_error=strava');
	}

	const state_valid = await verifyOauthState(user.id, 'strava', state);
	if (!state_valid) {
		return redirect(HttpStatusCode.SEE_OTHER, '/?oauth_error=strava');
	}

	const scopes = url.searchParams.get('scope')?.split(',') ?? [];
	const success = await strava.receiveAccessToken(user.id, code, scopes.includes('activity:write'));
	if (!success) {
		return redirect(HttpStatusCode.SEE_OTHER, '/?oauth_error=strava');
	}

	await enqueueActivityHistory(user.id, 'strava');
	return redirect(HttpStatusCode.SEE_OTHER, '/?oauth_success=strava');
};
