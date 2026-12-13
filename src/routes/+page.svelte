<script lang="ts">
	import Dashboard from '#lib/Dashboard.svelte';
	import Modals from '#lib/Modals.svelte';
	import Page from '#lib/Page.svelte';
	import Pages from '#lib/Pages.svelte';
	import Activities from '#lib/Activities.svelte';
	import Account from '#lib/Account.svelte';
	import { page } from '$app/state';
	import { page_idx } from '#lib/client/page.svelte.js';

	const activity = $derived(page.url.searchParams.get('activity'));
</script>

{#if !page.data.user}
	<Account />
{:else}
	<Modals />
	<Pages {activity}>
		<Page>
			<Dashboard />
		</Page>
		{#if page.data.oauth_connections.length || page.data.hasActivities || activity}
			<Page>
				{#if page_idx.value === 1}
					{#key page.data.oauth_connections}
						<Activities />
					{/key}
				{/if}
			</Page>
		{/if}
		<Page>Seite 3</Page>
	</Pages>
{/if}
