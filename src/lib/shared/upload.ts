export const sports = [
	'Run',
	'TrailRun',
	'Ride',
	'GravelRide',
	'MountainBikeRide',
	'Walk',
	'Hike'
] as const;
export type Sport = (typeof sports)[number];

export function equipment(sport: Sport) {
	return sport.endsWith('Ride') ? 'bikes' : 'shoes';
}
