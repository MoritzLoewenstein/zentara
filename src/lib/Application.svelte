<script lang="ts">
	import { dashboard_content } from './client/dashboard.svelte.js';
	import { dashboardUrl } from './shared/dashboard.ts';
	import EditIcon from './icons/EditIcon.svelte';
	const { name, icon, link, groupIndex, itemIndex } = $props();
	const url = $derived(dashboardUrl(link));
	const displayUrl = $derived(url?.host ?? link);
</script>

{#if dashboard_content.editing}
	<div class="application-edit" class:noIcon={!icon} role="listitem">
		{#if icon}
			<img src={icon} alt={name} />
		{/if}
		<p class="name">{name}</p>
		<p class="url">{displayUrl}</p>
		<button
			type="button"
			title="edit application '{name}'"
			class="btn-small btn-secondary edit"
			disabled={dashboard_content.saving}
			onclick={() => dashboard_content.openEditor('applicationGroups', groupIndex, itemIndex)}
		>
			<EditIcon />
		</button>
	</div>
{:else}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve is absolute link -->
	<a href={url ? link : undefined} class:noIcon={!icon} target="_blank" rel="noopener noreferrer">
		{#if icon}
			<img src={icon} alt={name} />
		{/if}
		<p class="name">{name}</p>
		<p class="url">{displayUrl}</p>
	</a>
{/if}

<style>
	a {
		display: grid;
		grid-template-areas: 'icon name' 'icon url';
		gap: 0.5rem;
		height: 50px;

		&.noIcon {
			grid-template-areas: 'name' 'url';
		}
	}

	.application-edit {
		display: grid;
		grid-template-areas: 'icon name btn-edit' 'icon url btn-edit';
		gap: 0.5rem;

		&.noIcon {
			grid-template-areas: 'name btn-edit' 'url btn-edit';
		}
	}

	.application-edit button.edit {
		grid-area: btn-edit;
	}

	@media (hover: hover) {
		a:hover {
			text-decoration: none;
		}
		a:hover .name {
			text-decoration: underline;
		}
		a:hover .url {
			text-decoration: none !important;
		}
	}

	img {
		grid-area: icon;
		height: 50px;
		width: auto;
		object-fit: container;
	}

	.name {
		grid-area: name;
		margin: 0;
	}

	.url {
		grid-area: url;
		text-transform: uppercase;
		margin: 0;
		font-size: 0.65rem;
	}
</style>
