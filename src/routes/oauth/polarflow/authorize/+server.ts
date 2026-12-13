import { redirect, error } from '@sveltejs/kit';
import { getCurrentUser } from '#lib/server/session.ts';
import polarflow from '#lib/server/polarflow.ts';
import type { RequestHandler } from './$types';
import HttpStatusCode from '#lib/shared/HttpStatusCode.ts';

export const GET: RequestHandler = async ({ cookies }) => {
	const user = await getCurrentUser(cookies);
	if (!user) {
		return error(HttpStatusCode.UNAUTHORIZED, { message: 'unauthorized', code: 'unauthorized' });
	}

	const auth_url = await polarflow.getAuthUrl(user.id);
	return redirect(HttpStatusCode.SEE_OTHER, auth_url, { external: ['https://auth.polar.com'] });
};
