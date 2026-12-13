<script lang="ts">
	import AddIcon from './icons/AddIcon.svelte';
	import { dashboard_content } from './client/dashboard.svelte.js';
	import DeleteIcon from './icons/DeleteIcon.svelte';
	import Application from './Application.svelte';

	const { title, groupIndex, items } = $props();
	const uid = $props.id();

	function deleteApplicationGroup() {
		const confirmDelete = confirm(
			`Are you sure you want to delete the application group '${title}' ?`
		);
		if (!confirmDelete) return;
		dashboard_content.deleteGroup('applicationGroups', groupIndex);
	}
</script>

<section class="group" role="listitem" aria-owns="{uid}-list">
	{#if dashboard_content.editing}
		<div class="group-heading">
			<input
				type="text"
				value={title}
				class="group-title"
				aria-label="application group title"
				disabled={dashboard_content.saving}
				oninput={(e) =>
					dashboard_content.setGroupTitle('applicationGroups', groupIndex, e.currentTarget.value)}
			/>
			<button
				type="button"
				title="delete application group '{title}'"
				disabled={dashboard_content.saving}
				class="btn-small btn-danger delete"
				onclick={deleteApplicationGroup}
			>
				<DeleteIcon />
			</button>
		</div>
	{:else}
		<h3 class="group-title">{title}</h3>
	{/if}

	<div id="{uid}-list" class="items" role="group">
		{#each items as application, itemIndex (application)}
			<Application {...application} {groupIndex} {itemIndex} />
		{/each}
		{#if dashboard_content.editing}
			<button
				type="button"
				title="add application to group '{title}'"
				class="btn-secondary"
				disabled={dashboard_content.saving}
				onclick={() => dashboard_content.openEditor('applicationGroups', groupIndex)}
			>
				<AddIcon />
			</button>
		{/if}
	</div>
</section>

<style>
	.group-heading {
		display: flex;
		flex-direction: row;
		gap: 0.5rem;
	}

	.group-title {
		font-family: 'Courier New', Courier, monospace;
		font-weight: 700;
		color: var(--blue);
		display: block;
		font-size: 1.17em;
		margin-top: 0;
		margin-bottom: 1em;
		margin-left: 0;
		margin-right: 0;
	}

	input.group-title {
		background: none;
		outline: none;
		border: none;
		border-bottom: 1px dashed var(--blue);
		padding-bottom: 0;
	}

	.items {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		justify-content: flex-start;
		column-gap: 4rem;
		row-gap: 4rem;
	}
</style>
