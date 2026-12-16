<script lang="ts">
	import EditorModal from './EditorModal.svelte';
	import { dashboard_content } from './client/dashboard.svelte.js';
	import type { Application } from './shared/dashboard.ts';
	import CloseIcon from './icons/CloseIcon.svelte';

	const { item }: { item?: Application } = $props();
	let name = $derived(item?.name ?? '');
	let link = $derived(item?.link ?? '');
	let icon = $derived(item?.icon ?? null);
	let reading = $state(false);
	let iconInput: HTMLInputElement;

	function saveApplication(event: SubmitEvent) {
		event.preventDefault();
		if (!reading) dashboard_content.saveItem({ name: name.trim(), link, icon });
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

<EditorModal kind="application" editing={!!item} onsubmit={saveApplication} disabled={reading}>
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
</EditorModal>

<style>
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
</style>
