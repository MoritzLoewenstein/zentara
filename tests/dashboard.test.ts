import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
	dashboard_content as dashboard,
	dashboard_view,
	DASHBOARD_VIEW
} from '#lib/client/dashboard.svelte.ts';
import { dashboardSchema, dashboardUrl, type Dashboard } from '#lib/shared/dashboard.ts';

const original: Dashboard = {
	applicationGroups: [
		{ title: 'Apps', items: [{ name: 'Status', link: 'http://localhost:8080', icon: null }] }
	],
	bookmarkGroups: [{ title: 'Links', items: [{ title: 'Docs', link: 'https://example.org' }] }]
};

beforeEach(() => {
	dashboard.initialize(structuredClone(original));
	dashboard.begin();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

it('keeps one isolated draft until cancel and reopens the saved dashboard', () => {
	dashboard.setGroupTitle('applicationGroups', 0, 'New');
	dashboard.openEditor('bookmarkGroups', 0, 0);
	dashboard.openEditor('applicationGroups', 0);
	dashboard.deleteItem();
	dashboard.addGroup('applicationGroups');
	dashboard.begin();
	expect(dashboard.value.applicationGroups).toHaveLength(2);
	expect(dashboard.value.bookmarkGroups[0].items).toEqual([]);
	dashboard.openEditor('applicationGroups', 1);
	dashboard.cancel();
	expect(dashboard.editor).toBeNull();
	expect(dashboard.value).toEqual(original);
	dashboard.begin();
	expect(dashboard.value).toEqual(original);
});

it('rejects malformed legacy links at save but allows repair', async () => {
	const legacy = structuredClone(original);
	legacy.applicationGroups[0].items[0].link = 'bad link';
	dashboard.initialize(legacy);
	dashboard.begin();
	const post = vi.fn().mockResolvedValue(Response.json(original));
	vi.stubGlobal('fetch', post);
	expect(dashboardUrl('bad link')).toBeNull();
	expect(await dashboard.save()).toContain('links');
	expect(post).not.toHaveBeenCalled();
	dashboard.openEditor('applicationGroups', 0, 0);
	dashboard.saveItem(original.applicationGroups[0].items[0]);
	await dashboard.save();
	expect(post).toHaveBeenCalledOnce();
	expect(dashboard_view.value).toBe(DASHBOARD_VIEW.DASHBOARD);
});

it('blocks edits and duplicate saves until the processed dashboard arrives', async () => {
	const response = Promise.withResolvers<Response>();
	const post = vi.fn().mockReturnValue(response.promise);
	vi.stubGlobal('fetch', post);
	dashboard.openEditor('applicationGroups', 0, 0);
	dashboard.saveItem({ ...original.applicationGroups[0].items[0], icon: 'unprocessed' });
	const save = dashboard.save();
	await dashboard.save();
	dashboard.cancel();
	dashboard.deleteGroup('bookmarkGroups', 0);
	dashboard.setGroupTitle('applicationGroups', 0, 'Changed');
	dashboard.openEditor('applicationGroups', 0);
	expect(dashboard.saving).toBe(true);
	expect(dashboard.editor).toBeNull();
	expect(dashboard.value.bookmarkGroups).toEqual(original.bookmarkGroups);
	expect(dashboard.value.applicationGroups[0].title).toBe('Apps');
	expect(dashboard.value.applicationGroups[0].items[0].icon).toBe('unprocessed');
	expect(post).toHaveBeenCalledOnce();
	response.resolve(Response.json(original));
	await save;
	expect(dashboard.saving).toBe(false);
	expect(dashboard.value.applicationGroups[0].items[0].icon).toBeNull();
});

it.each(['HTTP', 'network', 'invalid response'])(
	'retains the draft on %s failure',
	async (failure) => {
		const post = vi.fn();
		if (failure === 'network') post.mockRejectedValue(new Error('offline'));
		else
			post.mockResolvedValue(
				failure === 'HTTP' ? new Response(null, { status: 500 }) : Response.json({})
			);
		vi.stubGlobal('fetch', post);
		dashboard.deleteGroup('bookmarkGroups', 0);
		expect(await dashboard.save()).toContain('Failed');
		expect(dashboard.saving).toBe(false);
		expect(dashboard_view.value).toBe(DASHBOARD_VIEW.EDIT);
		expect(dashboard.value.bookmarkGroups).toEqual([]);
		dashboard.cancel();
		expect(dashboard.value).toEqual(original);
	}
);

it('validates nested data and disallows blank labels and non-web links', () => {
	for (const item of [
		{ title: ' ', link: 'https://example.com' },
		{ title: 'Docs', link: 'file:///docs' },
		null
	]) {
		expect(
			dashboardSchema.safeParse({
				...original,
				bookmarkGroups: [{ title: 'Links', items: [item] }]
			}).success
		).toBe(false);
	}
});
