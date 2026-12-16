<script lang="ts">
	import type { Snippet } from 'svelte';
	import CloseIcon from './icons/CloseIcon.svelte';

	const {
		title,
		open = true,
		onclose,
		children
	}: {
		title: string;
		open?: boolean;
		onclose: () => void;
		children: Snippet;
	} = $props();
	let dialog: HTMLDialogElement;
	$effect(() => {
		if (open) {
			dialog.showModal();
			dialog.querySelector<HTMLInputElement>('input[type="text"]:enabled')?.focus();
		} else dialog.close();
	});
</script>

<dialog bind:this={dialog} aria-label={title} {onclose}>
	<header>
		<h2>{title}</h2>
		<button
			type="button"
			class="btn-secondary btn-icon"
			title="close {title}"
			onclick={() => dialog.close()}
		>
			<CloseIcon />
		</button>
	</header>
	<div class="content">
		{@render children()}
	</div>
</dialog>

<style>
	dialog {
		box-sizing: border-box;
		width: min(26rem, 100% - 2rem);
		max-height: calc(100dvh - 2rem);
		padding: 0;
		background: white;
		color: var(--blue);
	}
	dialog[open] {
		display: flex;
		flex-direction: column;
	}
	header {
		display: flex;
	}
	h2 {
		display: flex;
		flex: 1;
		align-items: center;
		border-bottom: 1px dotted;
		padding-left: 1rem;
		margin: 0;
		font-size: 1.125rem;
	}
	button {
		appearance: none;
		padding: 0;
		width: 44px;
		height: 44px;
		border-width: 0 0 1px 1px;
	}
	.content {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		padding: 1rem;
		overflow: auto;
	}
</style>
