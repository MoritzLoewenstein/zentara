import { z } from 'zod';

export function dashboardUrl(link: string): URL | null {
	if (!/^https?:\/\//i.test(link) || !URL.canParse(link)) return null;
	return new URL(link);
}

const link = z.string().refine((value) => dashboardUrl(value) !== null);
const label = z.string().trim().min(1);
const application = z.object({ icon: z.string().nullable(), name: label, link });
const bookmark = z.object({ title: label, link });

export const dashboardSchema = z.object({
	applicationGroups: z.array(z.object({ title: z.string(), items: z.array(application) })),
	bookmarkGroups: z.array(z.object({ title: z.string(), items: z.array(bookmark) }))
});

export type Dashboard = z.infer<typeof dashboardSchema>;
export type Application = z.infer<typeof application>;
export type Bookmark = z.infer<typeof bookmark>;
