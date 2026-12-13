<script lang="ts">
	import { page } from '$app/state';
	import { browser } from '$app/env';
	import { dashboard_content } from '#lib/client/dashboard.svelte.js';
	import ApplicationGroup from '#lib/ApplicationGroup.svelte';
	import BookmarkGroup from '#lib/BookmarkGroup.svelte';
	import Section from '#lib/Section.svelte';

	if (browser) dashboard_content.initialize(page.data.dashboard);
	const dashboard_config = $derived(browser ? dashboard_content.value : page.data.dashboard);
</script>

<Section title="Applications" type="applications">
	{#each dashboard_config.applicationGroups as applicationGroup, groupIndex (applicationGroup)}
		<ApplicationGroup {...applicationGroup} {groupIndex} />
	{/each}
</Section>
<Section title="Bookmarks" type="bookmarks">
	{#each dashboard_config.bookmarkGroups as bookmarkGroup, groupIndex (bookmarkGroup)}
		<BookmarkGroup {...bookmarkGroup} {groupIndex} />
	{/each}
</Section>
