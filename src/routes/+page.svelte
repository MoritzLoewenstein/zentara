<script lang="ts">
	import Dashboard from '#lib/Dashboard.svelte';
	import Modals from '#lib/Modals.svelte';
	import Page from '#lib/Page.svelte';
	import Pages from '#lib/Pages.svelte';
	import Activities from '#lib/Activities.svelte';
	import Account from '#lib/Account.svelte';
	import { page } from '$app/state';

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
		{#if page.data.oauth_connections.length || page.data.activities.items.length || activity}
			<Page>
				{#key page.data.activities}
					<Activities initial={page.data.activities} />
				{/key}
			</Page>
		{/if}
		<Page>Seite 3</Page>
	</Pages>
{/if}
