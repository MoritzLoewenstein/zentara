export const ACTIVITY_RECORD_TYPE = {
	polarflow: 'polar.activity.v1',
	strava: 'strava.activity.v1'
} as const;

export type PolarFlowProfile = {
	basicInfo: {
		firstName: string;
		lastName: string;
		email: string;
	};
	physicalInformation: {
		birthday: string; // YYYY-MM-DD
	};
};
