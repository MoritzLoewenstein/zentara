import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_APP_NAMESPACE: { public: true, static: true },
	DATABASE_URL: { schema: (input) => input ?? 'file:./data/db.sqlite' },
	ORIGIN: { schema: (input) => input },
	POLARFLOW_CLIENT_ID: { schema: (input) => input ?? '' },
	POLARFLOW_CLIENT_SECRET: { schema: (input) => input ?? '' },
	STRAVA_CLIENT_ID: { schema: (input) => input ?? '' },
	STRAVA_CLIENT_SECRET: { schema: (input) => input ?? '' }
});
