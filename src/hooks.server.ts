import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { db } from '#lib/server/db.ts';
import strava from '#lib/server/strava.ts';
import { dev } from '$app/env';
import queue from '#lib/server/queue.ts';
import { notifySyncChange, recordSyncOutcome } from '#lib/server/activity_status.ts';
import {
	ACTIVITY_SYNC_JOB,
	POLAR_ROUTES_JOB,
	STRAVA_ACTIVITY_JOB,
	POLAR_POLL_MS,
	importActivityHistory,
	importPolarRoutes,
	importStravaActivity,
	pollPolarActivities
} from '#lib/server/activity_sync.ts';

export const handle: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	// Proxy compression can buffer live progress until the import is over.
	if (response.headers.get('content-type') === 'text/event-stream') {
		response.headers.set('content-encoding', 'identity');
	}
	return response;
};

export const init: ServerInit = async () => {
	db.init();
	queue.start(
		{
			[ACTIVITY_SYNC_JOB]: importActivityHistory,
			[POLAR_ROUTES_JOB]: importPolarRoutes,
			[STRAVA_ACTIVITY_JOB]: importStravaActivity
		},
		recordSyncOutcome,
		notifySyncChange
	);
	if (!dev) {
		const poll = () =>
			pollPolarActivities().catch((err) => console.error('polarflow poll failed', err));
		void poll();
		setInterval(poll, POLAR_POLL_MS).unref();
	}
	// Strava calls back during registration, so the HTTP server must be listening.
	setTimeout(() => {
		strava.init().catch((err) => console.error('strava init error:', err));
	}, 10);
};

export const handleError: HandleServerError = ({ error, kind }) => {
	if (kind === 'unknown') console.error(error);
};
