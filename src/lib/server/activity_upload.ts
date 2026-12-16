import { getActivities, enqueueStravaActivity } from './activity_sync';
import { getOauthAccountId, getOauthConnections } from './oauth_connection';
import polarflow from './polarflow';
import strava from './strava';
import { equipment, type Sport } from '../shared/upload';

const uploading = new Set<string>();

export async function uploadActivity(
	userId: string,
	recordId: string,
	sport: Sport,
	gearId: string
): Promise<{ message: string; id?: string; checkStrava?: boolean }> {
	if (uploading.has(recordId)) return { message: 'Upload already in progress.' };
	uploading.add(recordId);
	try {
		const [activity] = await getActivities(userId, undefined, recordId);
		if (!activity?.polarId || activity.stravaId)
			return { message: 'Only unpaired Polar activities can be uploaded.' };
		if (!activity.localStart || !activity.startedAt)
			return { message: 'Sync Polar history to restore the start time.' };
		const connections = await getOauthConnections(userId);
		const athlete = await getOauthAccountId(userId, 'strava');
		if (!athlete || !connections.some((c) => c.canUpload))
			return { message: 'Authorize Strava uploads first.' };
		if (gearId && gearId !== 'none') {
			const gear = await strava.gear(userId);
			if (!gear[equipment(sport)].some((item) => item.id === gearId))
				return { message: 'Choose available gear for this sport.' };
		}
		const track = await polarflow.track(
			userId,
			activity.polarId,
			activity.localStart,
			activity.startedAt
		);
		if (!track) return { message: 'Polar did not return a single GPS track for this activity.' };
		const file = new FormData();
		file.set('file', track, 'polar.gpx');
		file.set('data_type', 'gpx');
		file.set('external_id', `polar-${activity.polarId}.gpx`);
		file.set('sport_type', sport);
		if (activity.name) file.set('name', activity.name);
		if (athlete !== (await getOauthAccountId(userId, 'strava')))
			return { message: 'Strava account changed. Reload first.' };
		const result = await strava.upload(userId, file, gearId);
		if (result.id) await enqueueStravaActivity(athlete, result.id, 'create');
		return result;
	} finally {
		uploading.delete(recordId);
	}
}
