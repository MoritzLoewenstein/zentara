import { ORIGIN, STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET } from '$app/env/private';
import { token } from './util/token';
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
import { createHmac, timingSafeEqual } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import option from './option';
import type { RouteId } from '$app/types';
import { ACTIVITY_RECORD_TYPE } from '#lib/shared/types.ts';

const STRAVA_WEBHOOK_VERIFY_TOKEN_KEY = 'strava.webhook.verify_token';

type Gear = { id: string; name: string; retired?: boolean };
type Upload = {
	id_str?: string;
	id: number;
	activity_id?: number;
	activity_id_str?: string;
	error?: string;
};

class Strava {
	readonly recordType = ACTIVITY_RECORD_TYPE.strava;

	#getRedirectUrl() {
		const route: RouteId = '/oauth/strava/callback';
		const host = dev ? 'http://localhost:5173' : ORIGIN;
		return host + route;
	}

	async init(): Promise<void> {
		await this.#registerWebhook();
	}

	async getAuthUrl(user_id: string, upload = false): Promise<string> {
		const url = new URL('https://www.strava.com/oauth/authorize');
		url.searchParams.append('response_type', 'code');
		// https://developers.strava.com/docs/authentication/#detailsaboutrequestingaccess
		const SCOPES = ['read', 'activity:read_all', 'profile:read_all'];
		if (upload) {
			SCOPES.push('activity:write');
			url.searchParams.set('approval_prompt', 'force');
		}
		url.searchParams.append('scope', SCOPES.join(','));
		url.searchParams.append('client_id', STRAVA_CLIENT_ID);
		url.searchParams.append('redirect_uri', this.#getRedirectUrl());
		const state = token();
		url.searchParams.append('state', state);
		await setOauthState(user_id, 'strava', state);
		return url.toString();
	}

	async receiveAccessToken(
		user_id: string,
		oauth_code: string,
		canUpload: boolean
	): Promise<boolean> {
		const searchParams = new URLSearchParams();
		searchParams.append('client_id', STRAVA_CLIENT_ID);
		searchParams.append('client_secret', STRAVA_CLIENT_SECRET);
		searchParams.append('grant_type', 'authorization_code');
		searchParams.append('code', oauth_code);
		const res = await fetch('https://www.strava.com/oauth/token', {
			method: 'POST',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/x-www-form-urlencoded'
			},
			body: searchParams
		});

		if (!res.ok) {
			const body = await res.json();
			console.error('strava: receiveAccessToken failed', res.status, body);
			return false;
		}

		const body = await res.json();
		const [, profile] = await this.#fetch<JsonObject>(body.access_token, '/athlete');
		const athlete = body.athlete ?? profile;
		const athlete_id =
			athlete?.id_str ?? (Number.isSafeInteger(athlete?.id) ? String(athlete.id) : null);
		if (profile === null || !athlete_id) {
			console.error('strava: profile or athlete ID missing');
			return false;
		}
		await updateOauthConnection(
			user_id,
			'strava',
			body.access_token,
			body.refresh_token,
			body.expires_in,
			{ id: athlete_id, profile: { ...profile, canUpload } }
		);
		return true;
	}

	async #getAccessToken(user_id: string): Promise<string | null> {
		const access_token = await getAccessToken(user_id, 'strava');
		if (access_token) {
			return access_token;
		}

		const refresh_token = await getRefreshToken(user_id, 'strava');
		if (refresh_token === null) {
			// not connected or no refresh token in the db
			return null;
		}
		const searchParams = new URLSearchParams();
		searchParams.append('client_id', STRAVA_CLIENT_ID);
		searchParams.append('client_secret', STRAVA_CLIENT_SECRET);
		searchParams.append('grant_type', 'refresh_token');
		searchParams.append('refresh_token', refresh_token);
		const res = await fetch('https://www.strava.com/oauth/token', {
			method: 'POST',
			signal: AbortSignal.timeout(30_000),
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/x-www-form-urlencoded'
			},
			body: searchParams
		});

		if (!res.ok) {
			const body = await res.json();
			console.error('strava: getAccessToken failed', res.status, body);
			return null;
		}

		const body = await res.json();
		await updateOauthConnection(
			user_id,
			'strava',
			body.access_token,
			body.refresh_token,
			body.expires_in,
			{ previousRefreshToken: refresh_token }
		);
		return body.access_token;
	}

	async #fetch<T>(
		access_token: string,
		path: string,
		method = 'GET',
		body?: FormData | string
	): Promise<[number, T | null]> {
		const base_url = 'https://www.strava.com/api/v3';
		const url = new URL(base_url + path);
		const res = await fetch(url, {
			method,
			body,
			signal: AbortSignal.timeout(30_000),
			headers: {
				Accept: 'application/json',
				...(typeof body === 'string' && { 'Content-Type': 'application/json' }),
				Authorization: `Bearer ${access_token}`
			}
		});

		if (!res.ok) {
			if (res.status !== HttpStatusCode.NOT_FOUND)
				console.error('strava: failed request', res.status);
			return [res.status, null];
		}

		if (res.status === HttpStatusCode.NO_CONTENT) {
			return [res.status, null];
		}

		const data = await res.json();
		return [res.status, data];
	}

	async gear(userId: string) {
		const token = await this.#getAccessToken(userId);
		if (!token) throw new Error('Strava not connected');
		const [, athlete] = await this.#fetch<{ shoes?: Gear[]; bikes?: Gear[] }>(token, '/athlete');
		if (!athlete) throw new Error('Could not load Strava gear');
		const active = (items: Gear[] = []) =>
			items.filter((item) => !item.retired).map(({ id, name }) => ({ id, name }));
		return { shoes: active(athlete.shoes), bikes: active(athlete.bikes) };
	}

	async upload(userId: string, file: FormData, gearId: string) {
		const token = await this.#getAccessToken(userId);
		if (!token) return { message: 'Reconnect Strava to upload.' };
		const [status, submitted] = await this.#fetch<Upload>(token, '/uploads', 'POST', file);
		if (status === 401 || status === 403)
			return { message: 'Reconnect Strava with activity write access.' };
		const uploadId = submitted?.id_str ?? (Number.isSafeInteger(submitted?.id) && submitted?.id);
		if (!submitted || !uploadId)
			return {
				message: 'Strava did not confirm the upload. Check Strava before retrying.',
				checkStrava: true
			};
		let upload: Upload | null = submitted;
		for (let i = 0; upload && i <= 15; i++) {
			if (upload.error)
				return /duplicate/i.test(upload.error)
					? { message: 'This activity already exists on Strava.', checkStrava: true }
					: { message: 'Strava rejected the track.' };
			const id =
				upload.activity_id_str ?? (Number.isSafeInteger(upload.activity_id) && upload.activity_id);
			if (id) {
				// Strava accepts equipment only after processing the file.
				if (gearId) {
					const [, updated] = await this.#fetch<{ gear_id: string | null }>(
						token,
						`/activities/${id}`,
						'PUT',
						JSON.stringify({ gear_id: gearId })
					).catch(() => [0, null] as const);
					if (!updated || (updated.gear_id ?? 'none') !== gearId)
						return { id: String(id), message: 'Uploaded. Set the gear on Strava.' };
				}
				return { id: String(id), message: 'Uploaded to Strava.' };
			}
			if (i === 15) break;
			await delay(1000);
			[, upload] = await this.#fetch<Upload>(token, `/uploads/${uploadId}`);
		}
		return {
			message: 'Upload sent. Check Strava for processing and gear before retrying.',
			checkStrava: true
		};
	}

	async delete(user_id: string): Promise<boolean> {
		await deleteConnection(user_id, 'strava');
		return true;
	}

	/**
	 * Register the app-level webhook subscription with Strava.
	 * Strava only allows a single subscription per application.
	 * https://developers.strava.com/docs/webhooks/
	 */
	async #registerWebhook(): Promise<void> {
		if (dev) {
			console.info('strava: skipping webhook registration in dev');
			return;
		}
		if (!STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET || !ORIGIN) {
			console.warn('strava: missing env, skipping webhook registration');
			return;
		}

		const route: RouteId = '/api/webhook/strava';
		const callback_url = ORIGIN + route;
		try {
			const listUrl = new URL('https://www.strava.com/api/v3/push_subscriptions');
			listUrl.searchParams.append('client_id', STRAVA_CLIENT_ID);
			listUrl.searchParams.append('client_secret', STRAVA_CLIENT_SECRET);
			const listRes = await fetch(listUrl);
			if (!listRes.ok) {
				console.error(
					'strava: failed to list webhook subscriptions',
					listRes.status,
					await listRes.text()
				);
				return;
			}
			const subs: Array<{ id: number; callback_url: string }> = await listRes.json();
			const matching = subs.find((s) => s.callback_url === callback_url);
			if (matching) {
				console.info('strava: webhook already registered, id=', matching.id);
				return;
			}

			// remove any stale subscriptions pointing somewhere else
			for (const sub of subs) {
				const delUrl = new URL(`https://www.strava.com/api/v3/push_subscriptions/${sub.id}`);
				delUrl.searchParams.append('client_id', STRAVA_CLIENT_ID);
				delUrl.searchParams.append('client_secret', STRAVA_CLIENT_SECRET);
				await fetch(delUrl, { method: 'DELETE' });
			}

			const verify_token = token();
			await option.set(STRAVA_WEBHOOK_VERIFY_TOKEN_KEY, verify_token);
			const createBody = new URLSearchParams();
			createBody.append('client_id', STRAVA_CLIENT_ID);
			createBody.append('client_secret', STRAVA_CLIENT_SECRET);
			createBody.append('callback_url', callback_url);
			createBody.append('verify_token', verify_token);

			const createRes = await fetch('https://www.strava.com/api/v3/push_subscriptions', {
				method: 'POST',
				headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
				body: createBody
			});
			// single-use
			await option.delete(STRAVA_WEBHOOK_VERIFY_TOKEN_KEY);
			if (!createRes.ok) {
				console.error('strava: failed to register webhook', createRes.status);
				return;
			}
			const created = await createRes.json();
			console.info('strava: webhook registered, id=', created.id);
		} catch (err) {
			console.error('strava: webhook registration error', err);
			await option.delete(STRAVA_WEBHOOK_VERIFY_TOKEN_KEY);
		}
	}

	/**
	 * Validate the GET callback handshake from Strava and return the challenge
	 * value to be echoed back, or null if validation fails.
	 */
	async verifySubscriptionChallenge(params: URLSearchParams): Promise<string | null> {
		const mode = params.get('hub.mode');
		const challenge = params.get('hub.challenge');
		const verify_token = params.get('hub.verify_token');
		if (mode !== 'subscribe' || !challenge || !verify_token) {
			return null;
		}
		const stored = await option.get(STRAVA_WEBHOOK_VERIFY_TOKEN_KEY);
		if (typeof stored !== 'string') {
			return null;
		}
		const a = Buffer.from(verify_token);
		const b = Buffer.from(stored);
		if (a.length !== b.length || !timingSafeEqual(a, b)) {
			return null;
		}
		return challenge;
	}

	/**
	 * Verify the webhook POST body against `X-Strava-Signature` (`t=<unix>,v1=<hex>`).
	 */
	verifyWebhookSignature(signatureHeader: string | null, rawBody: string): boolean {
		// Only log fixed reasons and numeric age, never the header, body or either digest.
		const reject = (reason: string, ageSeconds: number | null = null) => {
			console.warn('strava webhook: invalid signature', {
				reason,
				headerPresent: signatureHeader !== null,
				ageSeconds
			});
			return false;
		};
		if (!signatureHeader) {
			return reject('missing_or_empty_header');
		}
		if (!STRAVA_CLIENT_SECRET) {
			return reject('missing_client_secret');
		}
		const parts: Record<string, string> = {};
		for (const piece of signatureHeader.split(',')) {
			const eq = piece.indexOf('=');
			if (eq === -1) continue;
			parts[piece.slice(0, eq).trim()] = piece.slice(eq + 1).trim();
		}
		const t = parts.t;
		const v1 = parts.v1;
		if (!t || !v1) return reject('missing_signature_fields');
		const tNum = Number(t);
		if (!Number.isFinite(tNum)) return reject('invalid_timestamp');
		const ageSeconds = Date.now() / 1000 - tNum;
		if (Math.abs(ageSeconds) > 300) {
			return reject('timestamp_out_of_range', Math.round(ageSeconds));
		}

		const expected = createHmac('sha256', STRAVA_CLIENT_SECRET)
			.update(`${t}.${rawBody}`)
			.digest('hex');
		const a = Buffer.from(v1);
		const b = Buffer.from(expected);
		if (a.length !== b.length) return reject('invalid_signature_length', Math.round(ageSeconds));
		if (!timingSafeEqual(a, b)) return reject('digest_mismatch', Math.round(ageSeconds));
		return true;
	}

	async fetchActivity(user_id: string, activity_id: string): Promise<JsonObject | null> {
		const access_token = await this.#getAccessToken(user_id);
		if (!access_token) throw new Error('Missing Strava access token');
		const [status, activity] = await this.#fetch<JsonObject>(
			access_token,
			`/activities/${activity_id}`
		);
		if (status === HttpStatusCode.NOT_FOUND) return null;
		if (!activity) throw new Error('Strava activity request failed');
		return activity;
	}

	async *fetchActivities(user_id: string, to: Date): AsyncGenerator<JsonObject[]> {
		const access_token = await this.#getAccessToken(user_id);
		if (!access_token) throw new Error('Missing Strava access token');
		const searchParams = new URLSearchParams({
			before: String(Math.floor(to.getTime() / 1000)),
			per_page: '200'
		});
		for (let page = 1; ; page++) {
			searchParams.set('page', String(page));
			const [, activities] = await this.#fetch<JsonObject[]>(
				access_token,
				'/athlete/activities?' + searchParams
			);
			if (!Array.isArray(activities)) throw new Error('Strava activity request failed');
			if (!activities.length) return;
			yield activities;
		}
	}
}

const instance = new Strava();
export default instance;
