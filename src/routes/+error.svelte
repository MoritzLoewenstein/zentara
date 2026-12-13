<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
</script>

<main>
	<h1>Error {page.status}</h1>
	<p>{page.error?.message || 'Something went wrong'}</p>
	<a href={resolve('/')}>home</a>
</main>

<style>
	main {
		margin: 0 var(--side-padding);
	}
</style>
