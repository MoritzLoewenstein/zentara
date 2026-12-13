import { untrack } from 'svelte';
import {
	dashboardSchema,
	type Dashboard,
	type Application,
	type Bookmark
} from '#lib/shared/dashboard.ts';

export const DASHBOARD_VIEW = {
	DASHBOARD: 'default',
	INTRO: 'intro',
	SETTINGS: 'settings',
	EDIT: 'edit'
} as const;
type DashboardViewType = Exclude<(typeof DASHBOARD_VIEW)[keyof typeof DASHBOARD_VIEW], 'edit'>;

type Editor = { kind: keyof Dashboard; groupIndex: number; itemIndex?: number };

let view = $state<DashboardViewType>(DASHBOARD_VIEW.DASHBOARD);
let saved = $state.raw<Dashboard>({ applicationGroups: [], bookmarkGroups: [] });
let draft = $state<Dashboard | null>(null);
let editor = $state<Editor | null>(null);
let saving = $state(false);

export const dashboard_view = {
	get value() {
		return draft ? DASHBOARD_VIEW.EDIT : view;
	},
	set(mode: DashboardViewType) {
		if (!untrack(() => draft)) view = mode;
	}
};

function discard() {
	draft = null;
	editor = null;
}

export const dashboard_content = {
	get value() {
		return draft ?? saved;
	},
	get editing() {
		return draft !== null;
	},
	get editor() {
		return editor;
	},
	get saving() {
		return saving;
	},
	initialize(dashboard: Dashboard) {
		saved = dashboard;
		discard();
		view = DASHBOARD_VIEW.DASHBOARD;
		saving = false;
	},
	begin() {
		if (draft || view !== DASHBOARD_VIEW.DASHBOARD) return;
		draft = $state.snapshot(saved);
	},
	cancel() {
		if (!saving) discard();
	},
	addGroup(kind: keyof Dashboard) {
		if (draft && !saving && !editor) draft[kind].push({ title: '', items: [] });
	},
	setGroupTitle(kind: keyof Dashboard, index: number, title: string) {
		if (draft && !saving && !editor) draft[kind][index].title = title;
	},
	deleteGroup(kind: keyof Dashboard, index: number) {
		if (draft && !saving && !editor) draft[kind].splice(index, 1);
	},
	openEditor(kind: keyof Dashboard, groupIndex: number, itemIndex?: number) {
		if (!draft || saving || editor) return;
		editor = { kind, groupIndex, itemIndex };
	},
	closeEditor() {
		editor = null;
	},
	saveItem(item: Application | Bookmark) {
		if (!draft || !editor || saving) return;
		const { kind, groupIndex, itemIndex } = editor;
		const itemKind = 'name' in item ? 'applicationGroups' : 'bookmarkGroups';
		if (kind !== itemKind) return;
		const items = draft[kind][groupIndex].items;
		items[itemIndex ?? items.length] = item;
		editor = null;
	},
	deleteItem() {
		if (!draft || !editor || saving || editor.itemIndex === undefined) return;
		draft[editor.kind][editor.groupIndex].items.splice(editor.itemIndex, 1);
		editor = null;
	},
	async save() {
		if (!draft || saving || editor) return;
		const pending = draft;
		const result = dashboardSchema.safeParse(pending);
		if (!result.success)
			return 'Check application names, bookmark titles and HTTP(S) links before saving.';
		saving = true;
		try {
			const response = await fetch('/', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(result.data)
			});
			if (!response.ok) return 'Failed to save dashboard';
			const confirmed = dashboardSchema.parse(await response.json());
			if (draft === pending) {
				saved = confirmed;
				discard();
			}
		} catch {
			return 'Failed to save dashboard';
		} finally {
			if (draft === pending || !draft) saving = false;
		}
	}
};
