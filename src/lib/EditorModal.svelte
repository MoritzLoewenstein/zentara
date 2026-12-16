<script lang="ts">
	import type { Snippet } from 'svelte';
	import Modal from './Modal.svelte';
	import DeleteIcon from './icons/DeleteIcon.svelte';
	import { dashboard_content } from './client/dashboard.svelte.js';

	const {
		kind,
		editing,
		disabled = false,
		onsubmit,
		children
	}: {
		kind: 'application' | 'bookmark';
		editing: boolean;
		disabled?: boolean;
		onsubmit: (event: SubmitEvent) => void;
		children: Snippet;
	} = $props();

	function remove() {
		if (confirm(`Are you sure you want to delete this ${kind}?`)) dashboard_content.deleteItem();
	}
</script>

<Modal title="{editing ? 'edit' : 'create'} {kind}" onclose={dashboard_content.closeEditor}>
	<form {onsubmit}>
		{@render children()}
		<footer>
			{#if editing}
				<button type="button" title="delete {kind}" class="btn-danger btn-icon" onclick={remove}>
					<DeleteIcon />
				</button>
			{/if}
			<button type="submit" title="{editing ? 'save' : 'create'} {kind}" {disabled}>
				{editing ? 'save' : 'create'}
			</button>
		</footer>
	</form>
</Modal>

<style>
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
	}
	form > :global(label) {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.35rem;
		font-size: 0.875rem;
	}
	footer {
		display: flex;
		justify-content: flex-end;
	}
	button {
		min-height: 44px;
		appearance: none;
	}
	.btn-danger {
		margin-right: auto;
	}
</style>
