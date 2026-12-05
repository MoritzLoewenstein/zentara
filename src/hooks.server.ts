import type { HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { db } from '#lib/server/db.ts';
import strava from '#lib/server/strava.ts';
import polarflow from '#lib/server/polarflow.ts';

export const init: ServerInit = async () => {
	db.init();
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
