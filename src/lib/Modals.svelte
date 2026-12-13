<script lang="ts">
	import { dashboard_content } from '#lib/client/dashboard.svelte.js';
	import BookmarkEditModal from '#lib/BookmarkEditModal.svelte';
	import Toast from '#lib/Toast.svelte';
	import IntroModal from '#lib/IntroModal.svelte';
	import SaveDashboardModal from '#lib/SaveDashboardModal.svelte';
	import SettingsModal from '#lib/SettingsModal.svelte';
	import ApplicationEditModal from '#lib/ApplicationEditModal.svelte';
	const editor = $derived(dashboard_content.editor);
</script>

<Toast></Toast>
<SettingsModal></SettingsModal>
<IntroModal></IntroModal>
<SaveDashboardModal></SaveDashboardModal>
{#if editor}
	{@const { kind, groupIndex, itemIndex } = editor}
	{#if kind === 'applicationGroups'}
		<ApplicationEditModal
			item={itemIndex === undefined
				? undefined
				: dashboard_content.value[kind][groupIndex].items[itemIndex]}
		/>
	{:else}
		<BookmarkEditModal
			item={itemIndex === undefined
				? undefined
				: dashboard_content.value[kind][groupIndex].items[itemIndex]}
		/>
	{/if}
{/if}
