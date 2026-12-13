<script lang="ts">
	import Dashboard from '#lib/Dashboard.svelte';
	import Modals from '#lib/Modals.svelte';
	import Page from '#lib/Page.svelte';
	import Pages from '#lib/Pages.svelte';
	import Activities from '#lib/Activities.svelte';
</script>

<Modals />
<Pages>
	<Page>
		<Dashboard />
	</Page>
	<Page>
		<Activities />
	</Page>
	<Page>Seite 3</Page>
</Pages>
