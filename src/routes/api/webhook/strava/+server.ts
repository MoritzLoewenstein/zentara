import type { RequestHandler } from './$types';
import { json } from '@sveltejs/kit';
import strava from '#lib/server/strava.ts';
import { enqueueStravaActivity, stravaActivityAspect } from '#lib/server/activity_sync.ts';
import { z } from 'zod';

// Strava subscription validation: callback receives `hub.mode`, `hub.challenge`
// and `hub.verify_token` in the query string and must echo the challenge.
// https://developers.strava.com/docs/webhooks/
export const GET: RequestHandler = async ({ url }) => {
	const challenge = await strava.verifySubscriptionChallenge(url.searchParams);
	if (challenge === null) {
		return new Response(null, { status: 403 });
	}
	return json({ 'hub.challenge': challenge }, { status: 200 });
};

const eventHeader = z.object({
	object_type: z.string(),
	// Acknowledge unsupported aspects, but reject malformed (non-string) ones.
	aspect_type: stravaActivityAspect.or(z.string().transform(() => null))
});
const id = z.string().regex(/^[1-9]\d{0,18}$/);
const activityIds = z.object({ owner_id: id, object_id: id });

// Acknowledge within 2 seconds; only the worker calls Strava.
export const POST: RequestHandler = async ({ request }) => {
	const signature = request.headers.get('x-strava-signature');
	if (signature === null) {
		console.warn('strava webhook: missing signature', { headerPresent: false });
		return new Response(null, { status: 404 });
	}

	const rawBody = await request.text();
	if (!strava.verifyWebhookSignature(signature, rawBody)) {
		return new Response(null, { status: 401 });
	}

	let body: unknown;
	try {
		// Strava sends int64 IDs as JSON numbers. Read the original digits, not rounded Numbers.
		body = JSON.parse(rawBody, (key, value: unknown, context?: { source: string }) =>
			typeof value === 'number' && (key === 'owner_id' || key === 'object_id')
				? context?.source
				: value
		);
	} catch {
		return new Response(null, { status: 400 });
	}

	const event = eventHeader.safeParse(body);
	if (!event.success) return new Response(null, { status: 400 });
	const { object_type, aspect_type } = event.data;
	if (object_type === 'activity' && aspect_type !== null) {
		const ids = activityIds.safeParse(body);
		if (!ids.success) return new Response(null, { status: 400 });
		await enqueueStravaActivity(ids.data.owner_id, ids.data.object_id, aspect_type);
	}
	return new Response(null, { status: 200 });
};
