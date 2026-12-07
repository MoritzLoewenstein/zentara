import { redirect, error } from '@sveltejs/kit';
import { getSessionUserInfo } from '#lib/server/session.ts';
import { verifyOauthState } from '#lib/server/oauth_connection.ts';
import strava from '#lib/server/strava.ts';
import type { RequestHandler } from './$types';
import HttpStatusCode from '#lib/shared/HttpStatusCode.ts';
import { enqueueActivityHistory } from '#lib/server/activity_sync.ts';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const session_id = cookies.get('session_id');
	if (!session_id) {
		return error(HttpStatusCode.UNAUTHORIZED, { message: 'unauthorized', code: 'unauthorized' });
	}

	const user = await getSessionUserInfo(session_id);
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

	const success = await strava.receiveAccessToken(user.id, code);
	if (!success) {
		return redirect(HttpStatusCode.SEE_OTHER, '/?oauth_error=strava');
	}

	await enqueueActivityHistory(user.id, 'strava');
	return redirect(HttpStatusCode.SEE_OTHER, '/?oauth_success=strava');
};
