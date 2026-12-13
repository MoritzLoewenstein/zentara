import { ORIGIN, POLARFLOW_CLIENT_ID, POLARFLOW_CLIENT_SECRET } from '$app/env/private';
import { token } from './util/token';
import { z } from 'zod';
import { prisma } from './db';
import {
	setOauthState,
	updateOauthConnection,
	getAccessToken,
	deleteConnection,
	getRefreshToken
} from './oauth_connection';
import HttpStatusCode from '#lib/shared/HttpStatusCode.ts';
import { dev } from '$app/env';
import type { JsonObject } from '@prisma/client/runtime/client';
import { ACTIVITY_RECORD_TYPE, type PolarFlowProfile } from '#lib/shared/types.ts';
import type { RouteId } from '$app/types';

const HISTORY_FALLBACK = Temporal.PlainDateTime.from('2013-01-01T00:00:00');
const WINDOW_DAYS = 90;
const profileDates = z.object({
	basicInfo: z.object({ created: z.iso.datetime({ offset: true }) })
});

async function historyStart(userId: string, until: Date) {
	const account = await prisma.oAuthConnection.findUnique({
		where: { userId_provider: { userId, provider: 'polarflow' } },
		select: { externalAccountInfo: true }
	});
	const profile = profileDates.safeParse(account?.externalAccountInfo).data;
	if (!profile) return HISTORY_FALLBACK;
	const created = Temporal.Instant.from(profile.basicInfo.created);
	if (created.epochMilliseconds > until.getTime()) return HISTORY_FALLBACK;
	// Account timestamps are UTC, but session queries use local wall time.
	const start = created.toZonedDateTimeISO('UTC').toPlainDateTime().subtract({ days: 1 });
	return Temporal.PlainDateTime.compare(start, HISTORY_FALLBACK) < 0 ? HISTORY_FALLBACK : start;
}

class PolarFlow {
	readonly recordType = ACTIVITY_RECORD_TYPE.polarflow;

	#getRedirectUrl() {
		const route: RouteId = '/oauth/polarflow/callback';
		if (dev) {
			return `https://redir.monilo.org/http://localhost:5173${route}`;
		}
		return ORIGIN + route;
	}

	async getAuthUrl(user_id: string): Promise<string> {
		const url = new URL('https://auth.polar.com/oauth/authorize');
		url.searchParams.append('response_type', 'code');
		// https://www.polar.com/polar-api-v4/#scopes
		const SCOPES = ['profile:read', 'training_sessions:read'];
		url.searchParams.append('scope', SCOPES.join(' '));
		url.searchParams.append('client_id', POLARFLOW_CLIENT_ID as string);
		url.searchParams.append('redirect_uri', this.#getRedirectUrl());
		const state = token();
		url.searchParams.append('state', state);
		await setOauthState(user_id, 'polarflow', state);
		return url.toString();
	}

	async receiveAccessToken(user_id: string, oauth_code: string): Promise<boolean> {
		const searchParams = new URLSearchParams();
		searchParams.append('grant_type', 'authorization_code');
		searchParams.append('code', oauth_code);
		searchParams.append('redirect_uri', this.#getRedirectUrl());

		const polarClientAuth = Buffer.from(
			`${POLARFLOW_CLIENT_ID}:${POLARFLOW_CLIENT_SECRET}`
		).toString('base64');

		const res = await fetch('https://auth.polar.com/oauth/token', {
			method: 'POST',
			headers: {
				Accept: 'application/json',
				Authorization: `Basic ${polarClientAuth}`,
				'Content-Type': 'application/x-www-form-urlencoded'
			},
			body: searchParams
		});

		if (!res.ok) {
			const body = await res.json();
			console.error('polarflow: receiveAccessToken failed', res.status, body);
			return false;
		}

		const body = await res.json();
		const profile = await this.#fetchProfile(body.access_token);
		if (profile === null) {
			console.error('polarflow: profile failed');
			return false;
		}
		await updateOauthConnection(
			user_id,
			'polarflow',
			body.access_token,
			body.refresh_token,
			body.expires_in,
			{ id: profile.basicInfo.email, profile }
		);
		return true;
	}

	async #getAccessToken(user_id: string): Promise<string | null> {
		const access_token = await getAccessToken(user_id, 'polarflow');
		if (access_token) {
			return access_token;
		}

		const refresh_token = await getRefreshToken(user_id, 'polarflow');
		if (refresh_token === null) {
			// not connected or no refresh token in the db
			return null;
		}
		const searchParams = new URLSearchParams();
		searchParams.append('grant_type', 'refresh_token');
		searchParams.append('refresh_token', refresh_token);

		const polarClientAuth = Buffer.from(
			`${POLARFLOW_CLIENT_ID}:${POLARFLOW_CLIENT_SECRET}`
		).toString('base64');

		const res = await fetch('https://auth.polar.com/oauth/token', {
			method: 'POST',
			signal: AbortSignal.timeout(30_000),
			headers: {
				Accept: 'application/json',
				Authorization: `Basic ${polarClientAuth}`,
				'Content-Type': 'application/x-www-form-urlencoded'
			},
			body: searchParams
		});

		if (!res.ok) {
			const body = await res.json();
			console.error('polarflow: getAccessToken failed', res.status, body);
			return null;
		}

		const body = await res.json();
		await updateOauthConnection(
			user_id,
			'polarflow',
			body.access_token,
			body.refresh_token,
			body.expires_in,
			{ previousRefreshToken: refresh_token }
		);
		return body.access_token;
	}

	async #fetch<T>(access_token: string, path: string): Promise<[boolean, T | null]> {
		const base_url = 'https://www.polaraccesslink.com/v4/data';
		const url = new URL(base_url + path);
		const res = await fetch(url, {
			signal: AbortSignal.timeout(30_000),
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/json',
				Authorization: `Bearer ${access_token}`
			}
		});

		if (!res.ok) {
			console.error('polarflow: failed request', res.status);
			return [false, null];
		}

		if (res.status === HttpStatusCode.NO_CONTENT) {
			return [true, null];
		}

		const data = await res.json();
		return [true, data];
	}

	async delete(user_id: string): Promise<boolean> {
		await deleteConnection(user_id, 'polarflow');
		return true;
	}

	async #fetchProfile(access_token: string): Promise<PolarFlowProfile | null> {
		const [, response] = await this.#fetch<PolarFlowProfile | { accountData: PolarFlowProfile }>(
			access_token,
			'/user/account-data'
		);
		const profile = response && ('accountData' in response ? response.accountData : response);
		return profile?.basicInfo?.email ? profile : null;
	}

	async *fetchActivities(
		user_id: string,
		until: Date,
		recent = false,
		onWindow?: (current: number, total: number) => void
	): AsyncGenerator<JsonObject[]> {
		const access_token = await this.#getAccessToken(user_id);
		if (!access_token) throw new Error('Missing Polar Flow access token');
		// Polar accepts local wall times without an offset. Poll in the dashboard's
		// timezone; the full history also covers today's sessions up to UTC+14.
		let to = until
			.toTemporalInstant()
			.toZonedDateTimeISO(recent ? 'Europe/Berlin' : '+14:00')
			.toPlainDateTime();
		if (!recent) to = to.add({ seconds: 1 });
		const start = recent ? to.subtract({ days: 7 }) : await historyStart(user_id, until);
		const total = Math.ceil(start.until(to).total('days') / WINDOW_DAYS);
		for (let current = 1; current <= total; current++) {
			if (!recent) onWindow?.(current, total);
			const previous = to.subtract({ days: WINDOW_DAYS });
			const from = Temporal.PlainDateTime.compare(previous, start) < 0 ? start : previous;
			const searchParams = new URLSearchParams({
				from: from.toString({ smallestUnit: 'second' }),
				to: to.toString({ smallestUnit: 'second' })
			});
			const [success, response] = await this.#fetch<{ trainingSessions?: JsonObject[] }>(
				access_token,
				'/training-sessions/list?' + searchParams
			);
			if (!success) throw new Error('Polar Flow activity request failed');
			const sessions = response?.trainingSessions ?? [];
			if (!Array.isArray(sessions)) throw new Error('Invalid Polar Flow training sessions');
			yield sessions;
			to = from;
		}
	}
}

const instance = new PolarFlow();
export default instance;
