<script lang="ts">
	import Bookmark from './Bookmark.svelte';
	import { dashboard_content } from './client/dashboard.svelte.js';
	import AddIcon from './icons/AddIcon.svelte';
	import DeleteIcon from './icons/DeleteIcon.svelte';

	const { title, groupIndex, items } = $props();
	const uid = $props.id();

	function deleteBookmarkGroup() {
		const confirmDelete = confirm(
			`Are you sure you want to delete the bookmark group '${title}' ?`
		);
		if (!confirmDelete) return;
		dashboard_content.deleteGroup('bookmarkGroups', groupIndex);
	}
</script>

<section class="group" role="listitem" aria-owns="{uid}-list">
	{#if dashboard_content.editing}
		<div class="group-heading">
			<input
				type="text"
				value={title}
				class="group-title"
				aria-label="bookmark group title"
				disabled={dashboard_content.saving}
				oninput={(e) =>
					dashboard_content.setGroupTitle('bookmarkGroups', groupIndex, e.currentTarget.value)}
			/>
			<button
				type="button"
				title="delete bookmark group '{title}'"
				disabled={dashboard_content.saving}
				class="btn-small btn-danger delete"
				onclick={deleteBookmarkGroup}
			>
				<DeleteIcon />
			</button>
		</div>
	{:else}
		<h3 class="group-title">{title}</h3>
	{/if}
	<div id="{uid}-list" class="items" role="group">
		{#each items as bookmark, itemIndex (bookmark)}
			<Bookmark {...bookmark} {groupIndex} {itemIndex} />
		{/each}
		{#if dashboard_content.editing}
			<button
				type="button"
				title="add bookmark to group '{title}'"
				class="btn-secondary bookmark-add"
				disabled={dashboard_content.saving}
				onclick={() => dashboard_content.openEditor('bookmarkGroups', groupIndex)}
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
		margin-bottom: 0.5rem;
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
		flex-direction: column;
		row-gap: 0.5em;
	}

	button.bookmark-add {
		margin-top: 0.5rem;
		width: 100px;
		height: max-content;
		box-sizing: border-box;
		padding: 0;
		height: 26px;
	}
</style>
