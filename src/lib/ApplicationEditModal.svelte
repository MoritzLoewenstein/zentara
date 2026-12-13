<script lang="ts">
	import { onMount } from 'svelte';
	import { dashboard_content } from './client/dashboard.svelte.js';
	import type { Application } from './shared/dashboard.ts';
	import AddIcon from './icons/AddIcon.svelte';
	import DeleteIcon from './icons/DeleteIcon.svelte';
	import CloseIcon from './icons/CloseIcon.svelte';
	import SaveIcon from './icons/SaveIcon.svelte';

	const { item }: { item?: Application } = $props();
	let name = $derived(item?.name ?? '');
	let link = $derived(item?.link ?? '');
	let icon = $derived(item?.icon ?? null);
	let reading = $state(false);
	let dialog: HTMLDialogElement;
	let iconInput: HTMLInputElement;
	onMount(() => dialog.showModal());

	function saveApplication(event: SubmitEvent) {
		event.preventDefault();
		if (!reading) dashboard_content.saveItem({ name: name.trim(), link, icon });
	}

	function deleteApplication() {
		if (confirm('Are you sure you want to delete this application?'))
			dashboard_content.deleteItem();
	}

	function handleFileSelection() {
		const file = iconInput.files?.[0];
		if (!file) return;
		const reader = new FileReader();
		reading = true;
		reader.onload = () => {
			icon = reader.result as string;
		};
		reader.onloadend = () => {
			reading = false;
		};
		reader.onerror = () => {
			alert('Failed to read icon');
		};
		reader.readAsDataURL(file);
	}
</script>

<dialog bind:this={dialog} onclose={dashboard_content.closeEditor}>
	<form class="wrapper" onsubmit={saveApplication}>
		<h4>{item ? 'edit' : 'create'} application</h4>
		<label>
			name<input type="text" bind:value={name} placeholder="grafana" required pattern=".*\S.*" />
		</label>
		<label>
			link<input
				type="url"
				bind:value={link}
				placeholder="https://grafana.example.org"
				required
				pattern="[Hh][Tt][Tt][Pp][Ss]?://.+"
				title="Use an HTTP or HTTPS URL"
			/>
		</label>
		<label>
			icon<input
				bind:this={iconInput}
				type="file"
				disabled={reading}
				accept="image/png, image/jpeg, image/svg+xml"
				onchange={handleFileSelection}
			/>
		</label>
		{#if icon}
			<div class="icon-preview-wrapper">
				<img src={icon} alt="icon file preview" class="icon-preview" />
				<button
					class="btn-small btn-secondary"
					type="button"
					title="remove icon"
					disabled={reading}
					onclick={() => {
						icon = null;
						iconInput.value = '';
					}}
				>
					<CloseIcon />
				</button>
			</div>
		{/if}
		<div class="buttons">
			{#if item}
				<button
					type="button"
					title="delete application"
					class="btn-danger delete"
					onclick={deleteApplication}
				>
					<DeleteIcon />
				</button>
			{/if}
			<button
				type="button"
				title={item ? 'cancel application edit' : 'cancel application creation'}
				class="btn-secondary cancel"
				onclick={dashboard_content.closeEditor}
			>
				<CloseIcon />
			</button>
			<button
				type="submit"
				title={item ? 'save application' : 'create application'}
				disabled={reading}
			>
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
	.icon-preview-wrapper {
		position: relative;
		width: max-content;
		padding: 1rem;
	}
	.icon-preview {
		max-width: 100px;
		max-height: 100px;
		object-fit: contain;
		object-position: top left;
		margin-bottom: 2rem;
	}
	.icon-preview-wrapper button {
		position: absolute;
		top: 0;
		right: 0;
	}
	.buttons {
		display: flex;
		justify-content: flex-end;
		column-gap: 1rem;
	}
	.buttons .cancel {
		margin-left: auto;
	}
</style>
