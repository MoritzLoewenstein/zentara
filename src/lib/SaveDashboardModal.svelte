<script lang="ts">
	import CloseIcon from './icons/CloseIcon.svelte';
	import SaveIcon from './icons/SaveIcon.svelte';
	import { dashboard_content } from './client/dashboard.svelte.js';
	import { toast } from './client/toast.svelte';

	let dialog: HTMLDialogElement;
	$effect(() => {
		if (dashboard_content.editing && !dashboard_content.editor) {
			dialog.show();
		} else {
			dialog.close();
		}
	});

	async function saveDashboard() {
		const error = await dashboard_content.save();
		if (error) toast.add(error);
	}
</script>

<dialog bind:this={dialog}>
	<div>
		<button
			title="cancel dashboard edit"
			class="btn-secondary btn-icon"
			disabled={dashboard_content.saving}
			onclick={dashboard_content.cancel}
		>
			<CloseIcon />
		</button>
		<button
			class="btn-icon"
			title="save dashboard"
			disabled={dashboard_content.saving}
			onclick={saveDashboard}
		>
			<SaveIcon />
		</button>
	</div>
</dialog>

<style>
	dialog {
		position: fixed;
		z-index: 1;
		right: var(--side-padding);
		bottom: 2rem;
		margin-right: 0;
		width: max-content;
		& > div {
			display: flex;
			flex-direction: row;
			column-gap: 1rem;
		}
	}
</style>
