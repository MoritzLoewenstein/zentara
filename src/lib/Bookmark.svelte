<script lang="ts">
	import { dashboard_content } from './client/dashboard.svelte.js';
	import { dashboardUrl } from './shared/dashboard.ts';
	import EditIcon from './icons/EditIcon.svelte';
	const { title, link, groupIndex, itemIndex } = $props();
</script>

{#if dashboard_content.editing}
	<div class="bookmark-edit" role="listitem">
		<p>{title}</p>
		<button
			type="button"
			title="edit bookmark '{title}'"
			class="btn-small btn-secondary edit"
			disabled={dashboard_content.saving}
			onclick={() => dashboard_content.openEditor('bookmarkGroups', groupIndex, itemIndex)}
		>
			<EditIcon />
		</button>
	</div>
{:else}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve is absolute link -->
	<a href={dashboardUrl(link) ? link : undefined} target="_blank" rel="noopener noreferrer">
		{title}
	</a>
{/if}

<style>
	a {
		line-height: 22px;
	}

	a:hover {
		text-decoration: underline;
	}

	.bookmark-edit {
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: space-between;
		column-gap: 0.5rem;
	}

	.bookmark-edit p {
		margin: 0;
		line-height: 22px;
	}

	.bookmark-edit button.edit {
		cursor: pointer;
		margin-left: auto;
	}
</style>
