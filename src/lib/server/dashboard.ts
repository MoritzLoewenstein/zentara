import { prisma } from './db.js';
import type { Dashboard } from '#lib/shared/dashboard.ts';

export async function saveDashboard(user_id: string, dashboard_config: Dashboard): Promise<void> {
	const config = JSON.stringify(dashboard_config);
	await prisma.dashboard.upsert({
		select: { userId: true },
		where: { userId: user_id },
		update: { config },
		create: { userId: user_id, config }
	});
}

export async function getDashboard(user_id: string): Promise<Dashboard> {
	const dashboard = await prisma.dashboard.findUnique({
		where: { userId: user_id },
		select: { config: true }
	});
	if (!dashboard) {
		return DASHBOARD_DEFAULT;
	}
	// Validate on save, not on read: legacy links must remain editable.
	return JSON.parse(dashboard.config);
}

const DASHBOARD_DEFAULT: Dashboard = {
	applicationGroups: [
		{
			title: 'Applications',
			items: [
				{
					icon: '',
					name: 'Example Application',
					link: 'https://example.com'
				}
			]
		}
	],
	bookmarkGroups: [
		{
			title: 'Bookmarks',
			items: [
				{
					title: 'Example Bookmark',
					link: 'https://example.com'
				}
			]
		}
	]
};
