<script lang="ts">
	import { resolve } from '$app/paths';
	import SaveIcon from './icons/SaveIcon.svelte';
</script>

<section>
	<h3>create database backup</h3>
	<p>
		This backup includes every user’s dashboard, account data and imported activities. Keep it in
		encrypted storage.
	</p>
	<form action={resolve('/backup')} method="post">
		<button type="submit"><span>download backup</span><SaveIcon /></button>
	</form>
</section>

<style>
	p {
		font-size: 14px;
	}

	h3 {
		margin-top: 1rem;
		margin-bottom: 0.25rem;
	}

	section {
		display: flex;
		flex-direction: column;
		row-gap: 0.5rem;
	}

	form {
		display: flex;
		flex-direction: column;
		row-gap: 0.5rem;
	}

	form button {
		display: flex;
		flex-direction: row;
		align-items: center;
		width: max-content;
		column-gap: 1rem;
	}
</style>
