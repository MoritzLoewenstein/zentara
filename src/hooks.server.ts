import type { HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { db } from '#lib/server/db.ts';
import strava from '#lib/server/strava.ts';
import polarflow from '#lib/server/polarflow.ts';
import queue from '#lib/server/queue.ts';
import {
	ACTIVITY_SYNC_JOB,
	STRAVA_ACTIVITY_JOB,
	importActivityHistory,
	importStravaActivity
} from '#lib/server/activity_sync.ts';

export const init: ServerInit = async () => {
	db.init();
	queue.start({
		[ACTIVITY_SYNC_JOB]: importActivityHistory,
		[STRAVA_ACTIVITY_JOB]: importStravaActivity
	});
	// these are async functions, but we do not await them
	// because we need the http server to start for them to work
	setTimeout(() => {
		strava.init().catch((err) => console.error('strava init error:', err));
		polarflow.init().catch((err) => console.error('polarflow init error:', err));
	}, 10);
};

export const handleError: HandleServerError = ({ error, kind }) => {
	if (kind === 'unknown') console.error(error);
};
