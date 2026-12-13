<script lang="ts">
	import { onMount } from 'svelte';
	import { dashboard_content } from './client/dashboard.svelte.js';
	import type { Bookmark } from './shared/dashboard.ts';
	import AddIcon from './icons/AddIcon.svelte';
	import CloseIcon from './icons/CloseIcon.svelte';
	import SaveIcon from './icons/SaveIcon.svelte';
	import DeleteIcon from './icons/DeleteIcon.svelte';

	const { item }: { item?: Bookmark } = $props();
	let title = $derived(item?.title ?? '');
	let link = $derived(item?.link ?? '');
	let dialog: HTMLDialogElement;
	onMount(() => dialog.showModal());

	function saveBookmark(event: SubmitEvent) {
		event.preventDefault();
		dashboard_content.saveItem({ title: title.trim(), link });
	}

	function deleteBookmark() {
		if (confirm('Are you sure you want to delete this bookmark?')) dashboard_content.deleteItem();
	}
</script>

<dialog bind:this={dialog} onclose={dashboard_content.closeEditor}>
	<form class="wrapper" onsubmit={saveBookmark}>
		<h4>{item ? 'edit' : 'create'} bookmark</h4>
		<label>
			title<input
				type="text"
				bind:value={title}
				placeholder="r/homelab"
				required
				pattern=".*\S.*"
			/>
		</label>
		<label>
			link<input
				type="url"
				bind:value={link}
				placeholder="https://reddit.com/r/homelab"
				required
				pattern="[Hh][Tt][Tt][Pp][Ss]?://.+"
				title="Use an HTTP or HTTPS URL"
			/>
		</label>
		<div class="buttons">
			{#if item}
				<button
					type="button"
					title="delete bookmark"
					class="btn-danger delete"
					onclick={deleteBookmark}
				>
					<DeleteIcon />
				</button>
			{/if}
			<button
				type="button"
				title={item ? 'cancel bookmark edit' : 'cancel bookmark creation'}
				class="btn-secondary cancel"
				onclick={dashboard_content.closeEditor}
			>
				<CloseIcon />
			</button>
			<button type="submit" title={item ? 'save bookmark' : 'create bookmark'}>
				{#if item}<SaveIcon />{:else}<AddIcon />{/if}
			</button>
		</div>
	</form>
</dialog>

<style>
	dialog .wrapper {
		display: flex;
		flex-direction: column;
		row-gap: 1rem;
	}
	h4 {
		margin: 0;
	}
	label {
		display: flex;
		flex-direction: column;
	}
	.buttons {
		display: flex;
		justify-content: space-between;
		column-gap: 1rem;
	}
	.buttons .cancel {
		margin-left: auto;
	}
</style>
