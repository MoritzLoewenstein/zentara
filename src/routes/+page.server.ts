import { fail, type Cookies } from '@sveltejs/kit';
import { createSession, getCurrentUser, SESSION_MAX_AGE } from '#lib/server/session.ts';
import { loginUser, createFirstUser, updateUserPassword, createUser } from '#lib/server/user.ts';
import {
	useRecoveryCode,
	getRecoveryCodeCount,
	createRecoveryCodes
} from '#lib/server/user_recovery.ts';
import { getUserInvites, createInvite, verifyInvite } from '#lib/server/user_invite.ts';
import { getDashboard } from '#lib/server/dashboard.ts';
import type { Actions, PageServerLoad } from './$types';
import HttpStatusCode from '#lib/shared/HttpStatusCode.ts';
import { getOauthConnections } from '#lib/server/oauth_connection.ts';
import { activityBatch } from '#lib/server/activity_sync.ts';
import { activityRevision } from '#lib/server/activity_changes.ts';
import { getActivityStatus } from '#lib/server/activity_status.ts';
import { getUnauthorizedData } from '#lib/server/unauthorized.ts';

export const load = (async ({ cookies, url, depends }) => {
	const user = await getCurrentUser(cookies);
	if (!user) return { user: null, account: await getUnauthorizedData(url.searchParams) };
	depends('app:integrations');

	const revision = activityRevision(user.id);
	const [recovery_code_count, dashboard, user_invites, oauth_connections, activities, syncStatus] =
		await Promise.all([
			getRecoveryCodeCount(user.id),
			getDashboard(user.id),
			user.is_admin ? getUserInvites(user.id) : [],
			getOauthConnections(user.id),
			activityBatch(user.id),
			getActivityStatus(user.id)
		]);
	return {
		user,
		dashboard,
		user_invites,
		oauth_connections,
		activities: { ...activities, revision },
		syncStatus,
		recovery_code_count
	};
}) satisfies PageServerLoad;

async function signIn(cookies: Cookies, userId: string) {
	cookies.set('session_id', await createSession(userId), { path: '/', maxAge: SESSION_MAX_AGE });
}

async function finishRegistration(cookies: Cookies, userId: string) {
	const recovery_codes = await createRecoveryCodes(userId);
	await signIn(cookies, userId);
	return { registered: true, recovery_codes };
}

function field(form: FormData, name: string) {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
}

export const actions = {
	login: async ({ request, cookies }) => {
		const form = await request.formData();
		const email = field(form, 'email');
		const password = field(form, 'password');
		if (!email || !password) {
			return fail(HttpStatusCode.UNPROCESSABLE_ENTITY, {
				message: 'missing email or password',
				code: 'unauthorized_validation'
			});
		}
		const user = await loginUser(email, password);
		if (!user) {
			return fail(HttpStatusCode.UNAUTHORIZED, {
				message: 'invalid login',
				code: 'unauthorized_validation'
			});
		}
		await signIn(cookies, user.id);
	},
	register: async ({ request, cookies }) => {
		const form = await request.formData();
		const email = field(form, 'email');
		const password = field(form, 'password');
		if (!email || !password) {
			return fail(HttpStatusCode.UNPROCESSABLE_ENTITY, {
				message: 'missing email or password',
				code: 'register_validation'
			});
		}
		let user;
		try {
			user = await createFirstUser(email, password);
		} catch {
			return fail(HttpStatusCode.CONFLICT, {
				message: 'invalid action',
				code: 'register_validation'
			});
		}
		return finishRegistration(cookies, user.id);
	},
	register_invite: async ({ request, cookies }) => {
		const form = await request.formData();
		const password = field(form, 'password');
		if (!password) {
			return fail(HttpStatusCode.UNPROCESSABLE_ENTITY, {
				message: 'missing email or password',
				code: 'invite_token_validation'
			});
		}
		const email = await verifyInvite(field(form, 'invite_token'));
		if (!email) {
			return fail(HttpStatusCode.FORBIDDEN, {
				message: 'invalid invite token',
				code: 'invite_token_validation'
			});
		}
		let user;
		try {
			user = await createUser(email, password);
		} catch {
			return fail(HttpStatusCode.INTERNAL_SERVER_ERROR, {
				message: 'failed to register with invite token',
				code: 'invite_token_validation'
			});
		}
		return finishRegistration(cookies, user.id);
	},
	recovery_code: async ({ request, cookies }) => {
		const form = await request.formData();
		const email = field(form, 'email');
		if (!email) {
			return fail(HttpStatusCode.UNPROCESSABLE_ENTITY, {
				message: 'missing email',
				code: 'recovery_code_validation'
			});
		}
		const recovery_code = field(form, 'recovery_code');
		const password = field(form, 'password');
		if (!recovery_code || !password) {
			return fail(HttpStatusCode.UNPROCESSABLE_ENTITY, {
				message: 'missing recovery_code or password',
				code: 'recovery_code_validation'
			});
		}
		const userId = await useRecoveryCode(email, recovery_code);
		if (!userId) {
			return fail(HttpStatusCode.UNAUTHORIZED, {
				message: 'invalid recovery code',
				code: 'recovery_code_validation'
			});
		}
		await updateUserPassword(userId, password);
		await signIn(cookies, userId);
	},
	recovery_codes: async ({ request, cookies }) => {
		const user = await getCurrentUser(cookies);
		if (!user)
			return fail(HttpStatusCode.UNAUTHORIZED, { message: 'unauthorized', code: 'unauthorized' });
		const password = field(await request.formData(), 'password');
		if (!password) {
			return fail(HttpStatusCode.UNPROCESSABLE_ENTITY, {
				message: 'missing password',
				code: 'recovery_codes_validation'
			});
		}
		if (!(await loginUser(user.email, password))) {
			return fail(HttpStatusCode.FORBIDDEN, {
				message: 'invalid password',
				code: 'recovery_codes_validation'
			});
		}
		return { recovery_codes: await createRecoveryCodes(user.id) };
	},
	invite: async ({ request, cookies }) => {
		const user = await getCurrentUser(cookies);
		if (!user?.is_admin) {
			return fail(user ? HttpStatusCode.FORBIDDEN : HttpStatusCode.UNAUTHORIZED, {
				message: 'unauthorized',
				code: 'unauthorized'
			});
		}
		const email = field(await request.formData(), 'email');
		if (!email) {
			return fail(HttpStatusCode.UNPROCESSABLE_ENTITY, {
				message: 'missing email',
				code: 'invite_validation'
			});
		}
		await createInvite(user.id, email);
	}
} satisfies Actions;
