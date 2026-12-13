import { getInvite } from './user_invite';
import { isFirstUser } from './user';

export async function getUnauthorizedData(searchParams: URLSearchParams) {
	if (await isFirstUser()) return { code: 'register' };

	if (searchParams.has('recovery_code')) {
		return { code: 'recovery_code' };
	}

	const invite_token = searchParams.get('invite_token');
	if (invite_token !== null) {
		const email = await getInvite(invite_token);
		if (!email) {
			return {
				code: 'invite_token_validation',
				message: 'invalid invite token'
			};
		}
		return {
			code: 'invite_token',
			invite_token,
			email
		};
	}

	return {
		code: 'unauthorized'
	};
}
