import { error } from '@sveltejs/kit';
import { getCurrentUser } from '#lib/server/session.ts';
import { db } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies }) => {
	const user = await getCurrentUser(cookies);
	if (!user) error(401, 'Please sign in again');
	if (!user.is_admin) error(403, 'Administrator access required');

	const stamp = new Date().toISOString().replaceAll(':', '-');
	return new Response(new Uint8Array(db.getBackup()), {
		headers: {
			'content-type': 'application/octet-stream',
			'content-disposition': `attachment; filename="zentara-${stamp}.sqlite"`,
			'cache-control': 'private, no-store'
		}
	});
};
