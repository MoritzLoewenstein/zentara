import { redirect, error } from '@sveltejs/kit';
import { getCurrentUser } from '#lib/server/session.ts';
import strava from '#lib/server/strava.ts';
import type { RequestHandler } from './$types';
import HttpStatusCode from '#lib/shared/HttpStatusCode.ts';

export const GET: RequestHandler = async ({ cookies, url }) => {
	const user = await getCurrentUser(cookies);
	if (!user) {
		return error(HttpStatusCode.UNAUTHORIZED, { message: 'unauthorized', code: 'unauthorized' });
	}

	const auth_url = await strava.getAuthUrl(user.id, url.searchParams.has('upload'));
	return redirect(HttpStatusCode.SEE_OTHER, auth_url, { external: ['https://www.strava.com'] });
};
