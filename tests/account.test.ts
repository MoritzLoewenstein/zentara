import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/server/db';
import { enqueueActivityHistory } from '../src/lib/server/activity_sync';
import { createRecoveryCodes, useRecoveryCode } from '../src/lib/server/user_recovery';
import { actions, load } from '../src/routes/+page.server';
import { ACTIVITY_RECORD_TYPE } from '../src/lib/shared/types';

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('$app/env/private', () => ({ ORIGIN: 'https://zentara.example.test' }));
// Keep real salted hashes and verification without production memory cost in the test runner.
vi.mock('argon2', async () => {
	const argon2 = await vi.importActual<typeof import('argon2')>('argon2');
	return {
		default: {
			hash: (value: string) => argon2.hash(value, { memoryCost: 1024, parallelism: 1 }),
			verify: argon2.verify
		}
	};
});
vi.mock('../src/lib/server/db', async () => {
	const { PrismaClient } = await import('../generated/prisma/client');
	const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3');
	const adapter = new PrismaBetterSqlite3({ url: ':memory:' });
	const connect = adapter.connect.bind(adapter);
	adapter.connect = async () => {
		const db = await connect();
		const migrations = new URL('../prisma/migrations/', import.meta.url);
		for (const entry of readdirSync(migrations).sort()) {
			if (/^\d/.test(entry)) {
				await db.executeScript(readFileSync(new URL(`${entry}/migration.sql`, migrations), 'utf8'));
			}
		}
		return db;
	};
	return { prisma: new PrismaClient({ adapter }) };
});

afterEach(async () => {
	vi.useRealTimers();
	await prisma.user.deleteMany();
});
afterAll(async () => {
	await prisma.$disconnect();
});

function client(sessionId?: string) {
	const cookies = {
		get: () => sessionId,
		set: (_name: string, value: string) => {
			sessionId = value;
		}
	};
	return {
		page: (query = '') =>
			load({
				cookies,
				depends: vi.fn(),
				url: new URL(`https://zentara.example.test/${query}`)
			} as unknown as Parameters<typeof load>[0]),
		post: (fields: Record<string, string>) =>
			({
				cookies,
				request: new Request('https://zentara.example.test/', {
					method: 'POST',
					body: new URLSearchParams(fields)
				})
			}) as unknown as Parameters<typeof actions.login>[0]
	};
}

const email = 'admin@example.test';
const password = 'test-password';

it('issues codes on registration only and keeps them usable after reload and login', async () => {
	const admin = client();
	expect(await admin.page()).toMatchObject({ user: null, account: { code: 'register' } });
	const registration = await actions.register(admin.post({ email, password }));
	if (!('registered' in registration)) throw new Error('Registration failed');
	expect(registration.recovery_codes).toHaveLength(5);
	expect(registration).not.toHaveProperty('dashboard');
	const original = await prisma.userRecoveryCode.findMany();
	expect(original).toHaveLength(5);
	for (let i = 0; i < 2; i++) {
		const page = await admin.page();
		expect(page).toMatchObject({
			user: { is_admin: true },
			recovery_code_count: 5,
			activities: { items: [], next: null }
		});
		expect(page).not.toHaveProperty('recovery_codes');
	}
	const guest = client();
	expect(await guest.page()).toMatchObject({ user: null, account: { code: 'unauthorized' } });
	expect(await actions.login(guest.post({ email, password: 'wrong' }))).toMatchObject({
		status: 401
	});
	await actions.login(guest.post({ email, password }));
	expect(await guest.page()).toMatchObject({ user: { email } });
	expect(await prisma.userRecoveryCode.findMany()).toEqual(original);
	const recovery = client();
	expect(await recovery.page('?recovery_code=')).toMatchObject({
		account: { code: 'recovery_code' }
	});
	await actions.recovery_code(
		recovery.post({
			email,
			password: 'new-password',
			recovery_code: registration.recovery_codes[0]
		})
	);
	expect(await recovery.page()).toMatchObject({ user: { email }, recovery_code_count: 4 });
	expect(await useRecoveryCode(email, registration.recovery_codes[0])).toBe(false);
});

it('uses the invite email, keeps admin privileges separate and scopes activity visibility', async () => {
	const admin = client();
	await actions.register(admin.post({ email, password }));
	const invited = client();
	const address = 'invited@example.test';
	await actions.invite(admin.post({ email: address }));
	const { token } = await prisma.userInvite.findFirstOrThrow();
	const link = `?invite_token=${token}`;
	expect(await invited.page(link)).toMatchObject({
		account: { email: address, invite_token: token }
	});
	const result = await actions.register_invite(invited.post({ invite_token: token, password }));
	if (!('registered' in result)) throw new Error('Invite registration failed');
	expect(result.recovery_codes).toHaveLength(5);
	expect(await client().page(link)).toMatchObject({ account: { message: 'invalid invite token' } });
	const page = await invited.page();
	expect(page.user).toMatchObject({ email: address, is_admin: false });
	expect(await actions.invite(invited.post({ email }))).toMatchObject({ status: 403 });
	const userId = page.user!.id;
	await prisma.userRecord.create({ data: { userId, recordType: 'other', value: {} } });
	expect((await invited.page()).activities?.items).toEqual([]);
	await prisma.userRecord.createMany({
		data: Array.from({ length: 51 }, (_, i) => ({
			userId,
			recordType: ACTIVITY_RECORD_TYPE.strava,
			value: { startedAt: new Date(i * 60000).toISOString() }
		}))
	});
	await prisma.oAuthConnection.create({
		data: {
			userId,
			provider: 'polarflow',
			externalAccountId: '123',
			accessToken: 'test',
			refreshToken: 'test'
		}
	});
	await enqueueActivityHistory(userId, 'polarflow');
	const reload = await invited.page('?oauth_success=polarflow');
	expect(reload.syncStatus?.polarflow.history.pending).toBe('queued');
	expect(reload.activities?.items).toHaveLength(50);
	expect(reload.activities?.items[0].startedAt).toBe('1970-01-01T00:50:00.000Z');
	expect(reload.activities?.next?.startedAt).toBe('1970-01-01T00:01:00.000Z');
	expect(reload.syncStatus?.strava.count).toBe(51);
	expect(reload).not.toHaveProperty('user_record_counts');
	expect((await admin.page()).activities?.items).toEqual([]);
	expect(await useRecoveryCode(address, result.recovery_codes[0])).toBe(userId);
});

it('preserves the previous codes when replacement fails after deletion', async () => {
	const admin = client();
	await actions.register(admin.post({ email, password }));
	const original = await prisma.userRecoveryCode.findMany();
	expect(await actions.recovery_codes(admin.post({ password: 'wrong' }))).toMatchObject({
		status: 403
	});
	await prisma.$executeRaw`CREATE TRIGGER reject_codes BEFORE INSERT ON user_recovery_codes BEGIN SELECT RAISE(ABORT, 'reject replacement'); END`;
	try {
		await expect(createRecoveryCodes(original[0].userId)).rejects.toThrow();
	} finally {
		await prisma.$executeRaw`DROP TRIGGER reject_codes`;
	}
	expect(await prisma.userRecoveryCode.findMany()).toEqual(original);
	const result = await actions.recovery_codes(admin.post({ password }));
	if (!('recovery_codes' in result)) throw new Error('Regeneration failed');
	expect(result.recovery_codes).toHaveLength(5);
	expect(await prisma.userRecoveryCode.count()).toBe(5);
	expect(await prisma.userRecoveryCode.findMany()).not.toEqual(original);
});

const day = 24 * 60 * 60 * 1000;
it.each([
	[14 * day - 1, day - 1, true],
	[14 * day, 1000, false],
	[2 * day, day, false]
])('checks age %i ms and idle time %i ms before touching the session', async (age, idle, valid) => {
	vi.useFakeTimers({ toFake: ['Date'] });
	const now = Date.now();
	const updatedAt = new Date(now - idle);
	await prisma.user.create({ data: { id: 'test', email, password } });
	await prisma.session.create({
		data: { id: 'session', userId: 'test', createdAt: new Date(now - age), updatedAt }
	});
	const { user } = await client('session').page();
	expect(user?.email ?? null).toBe(valid ? email : null);
	expect((await prisma.session.findFirstOrThrow()).updatedAt).toEqual(
		valid ? new Date(now) : updatedAt
	);
});
