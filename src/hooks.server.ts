import type { HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { db } from '#lib/server/db.ts';
import strava from '#lib/server/strava.ts';
import { dev } from '$app/env';
import queue from '#lib/server/queue.ts';
import {
	ACTIVITY_SYNC_JOB,
	STRAVA_ACTIVITY_JOB,
	importActivityHistory,
	importStravaActivity,
	pollPolarActivities
} from '#lib/server/activity_sync.ts';

export const init: ServerInit = async () => {
	db.init();
	queue.start({
		[ACTIVITY_SYNC_JOB]: importActivityHistory,
		[STRAVA_ACTIVITY_JOB]: importStravaActivity
	});
	if (!dev) {
		const poll = () =>
			pollPolarActivities().catch((err) => console.error('polarflow poll failed', err));
		void poll();
		setInterval(poll, 5 * 60_000).unref();
	}
	// Strava calls back during registration, so the HTTP server must be listening.
	setTimeout(() => {
		strava.init().catch((err) => console.error('strava init error:', err));
	}, 10);
};

export const handleError: HandleServerError = ({ error, kind }) => {
	if (kind === 'unknown') console.error(error);
};
