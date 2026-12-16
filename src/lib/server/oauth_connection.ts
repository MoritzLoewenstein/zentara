import crypto from 'node:crypto';
import { notifyActivityChange } from './activity_changes';
import { prisma } from './db.js';
import type { JsonObject } from '../../../generated/prisma/internal/prismaNamespace.js';

export type OAuthProvider = 'polarflow' | 'strava';

export async function setOauthState(
	user_id: string,
	provider: OAuthProvider,
	oauth_state: string
): Promise<void> {
	await prisma.oAuthConnection.upsert({
		select: { userId: true },
		where: {
			userId_provider: {
				userId: user_id,
				provider
			}
		},
		update: {
			oauthState: oauth_state
		},
		create: {
			userId: user_id,
			provider,
			oauthState: oauth_state
		}
	});
}

export async function verifyOauthState(
	user_id: string,
	provider: OAuthProvider,
	oauth_state_expected: string
): Promise<boolean> {
	const connection = await prisma.oAuthConnection.findUnique({
		where: {
			userId_provider: {
				userId: user_id,
				provider
			}
		},
		select: { oauthState: true }
	});

	const oauth_state = connection?.oauthState;
	if (!oauth_state || !oauth_state_expected || oauth_state.length !== oauth_state_expected.length) {
		return false;
	}

	// both state exist and are the same length, check for equality
	const oauth_state_buf = Buffer.from(oauth_state);
	const oauth_state_expected_buf = Buffer.from(oauth_state_expected);
	const oauth_state_valid = crypto.timingSafeEqual(oauth_state_buf, oauth_state_expected_buf);
	if (oauth_state_valid) {
		await prisma.oAuthConnection.update({
			select: { userId: true },
			where: {
				userId_provider: {
					userId: user_id,
					provider
				}
			},
			data: { oauthState: null }
		});
	}
	return oauth_state_valid;
}

export async function updateOauthConnection(
	user_id: string,
	provider: OAuthProvider,
	access_token: string,
	refresh_token: string,
	expires_in: number,
	account: { id: string; profile: JsonObject } | { previousRefreshToken: string }
): Promise<void> {
	// expiration as unix with 60s buffer
	const tokens = {
		accessToken: access_token,
		refreshToken: refresh_token,
		expiresAt: new Date((Math.floor(Date.now() / 1000) + expires_in - 60) * 1000)
	};
	if ('previousRefreshToken' in account) {
		await prisma.oAuthConnection.updateMany({
			where: { userId: user_id, provider, refreshToken: account.previousRefreshToken },
			data: tokens
		});
	} else {
		await prisma.oAuthConnection.update({
			where: { userId_provider: { userId: user_id, provider } },
			data: { ...tokens, externalAccountId: account.id, externalAccountInfo: account.profile }
		});
	}
}

export async function getAccessToken(
	user_id: string,
	provider: OAuthProvider
): Promise<string | null> {
	const connection = await prisma.oAuthConnection.findUnique({
		where: {
			userId_provider: {
				userId: user_id,
				provider
			},
			expiresAt: {
				gt: new Date()
			}
		},
		select: { accessToken: true }
	});

	return connection?.accessToken || null;
}

export async function getRefreshToken(
	user_id: string,
	provider: OAuthProvider
): Promise<string | null> {
	const connection = await prisma.oAuthConnection.findUnique({
		where: {
			userId_provider: {
				userId: user_id,
				provider
			}
		},
		select: { refreshToken: true }
	});

	return connection?.refreshToken || null;
}

export async function getOauthConnections(user_id: string) {
	const connections = await prisma.oAuthConnection.findMany({
		where: {
			userId: user_id,
			externalAccountId: { not: '' },
			accessToken: {
				not: null
			},
			refreshToken: {
				not: null
			}
		},
		select: {
			provider: true,
			externalAccountInfo: true
		}
	});
	return connections.map(({ provider, externalAccountInfo }) => {
		const profile = externalAccountInfo as {
			basicInfo?: { firstName?: string; lastName?: string };
			firstname?: string;
			lastname?: string;
			canUpload?: boolean;
		} | null;
		const parts =
			provider === 'polarflow'
				? [profile?.basicInfo?.firstName, profile?.basicInfo?.lastName]
				: [profile?.firstname, profile?.lastname];
		return {
			provider,
			canUpload: provider === 'strava' && profile?.canUpload === true,
			accountName: parts
				.filter((part) => typeof part === 'string')
				.join(' ')
				.trim()
		};
	});
}

export async function getOauthAccountId(
	user_id: string,
	provider: OAuthProvider
): Promise<string | null> {
	const connection = await prisma.oAuthConnection.findUnique({
		where: {
			userId_provider: {
				userId: user_id,
				provider
			}
		},
		select: {
			externalAccountId: true
		}
	});
	return connection?.externalAccountId ?? null;
}

export async function getConnectionStatus(
	user_id: string,
	provider: OAuthProvider
): Promise<boolean> {
	const connection = await prisma.oAuthConnection.findUnique({
		where: {
			userId_provider: {
				userId: user_id,
				provider
			}
		},
		select: { accessToken: true }
	});

	return !!connection?.accessToken;
}

export async function deleteConnection(user_id: string, provider: OAuthProvider): Promise<void> {
	await prisma.oAuthConnection.delete({
		select: { userId: true },
		where: {
			userId_provider: {
				userId: user_id,
				provider
			}
		}
	});
	notifyActivityChange(user_id, 'status');
}
