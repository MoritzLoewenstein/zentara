import { redirect, error } from '@sveltejs/kit';
import { getSessionUserInfo } from '#lib/server/session.ts';
import { verifyOauthState } from '#lib/server/oauth_connection.ts';
import polarflow from '#lib/server/polarflow.ts';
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
		return redirect(HttpStatusCode.SEE_OTHER, '/?oauth_error=polarflow');
	}

	const state_valid = await verifyOauthState(user.id, 'polarflow', state);
	if (!state_valid) {
		return redirect(HttpStatusCode.SEE_OTHER, '/?oauth_error=polarflow');
	}

	const success = await polarflow.receiveAccessToken(user.id, code);
	if (!success) {
		return redirect(HttpStatusCode.SEE_OTHER, '/?oauth_error=polarflow');
	}

	await enqueueActivityHistory(user.id, 'polarflow');
	return redirect(HttpStatusCode.SEE_OTHER, '/?oauth_success=polarflow');
};
