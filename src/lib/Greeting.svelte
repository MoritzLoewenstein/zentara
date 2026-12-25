<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { dashboard_view, dashboard_content, DASHBOARD_VIEW } from './client/dashboard.svelte.js';
	import LogoutIcon from './icons/LogoutIcon.svelte';
	import SettingsIcon from './icons/SettingsIcon.svelte';
	import EditIcon from './icons/EditIcon.svelte';
	import { resolve } from '$app/paths';
	import { page_idx } from './client/page.svelte.js';

	let date = $state(new Date());
	onMount(() => {
		const interval = setInterval(() => {
			date = new Date();
		}, 1000);

		return () => clearInterval(interval);
	});

	const greeting = $derived.by(() => {
		const hour = date.getHours();
		if (hour < 6) {
			return 'Good night';
		}
		if (hour < 12) {
			return 'Good morning';
		}
		if (hour < 18) {
			return 'Good afternoon';
		}

		return 'Good evening';
	});

	const dateFormatter = new Intl.DateTimeFormat(undefined, {
		dateStyle: 'full',
		timeStyle: 'medium',
		timeZone: 'Europe/Berlin'
	});
	const formattedDate = $derived.by(() => dateFormatter.format(date));

	const editing = $derived(dashboard_content.editing);
	const detail = $derived(
		page.data.user && page_idx.value === 1 && page.url.searchParams.get('activity')
	);
</script>

<hr class={{ detail }} />
<div>
	{#if detail}
		<a class="back" href={resolve('/')}>← All activities</a>
	{:else}
		<p>{formattedDate}</p>
	{/if}
	{#if page.data.user && !detail}
		<button
			onclick={dashboard_content.begin}
			disabled={editing || page_idx.value !== 0}
			title="edit dashboard"
			class="edit"
			class:hidden={page_idx.value !== 0}
			class:active={editing}
		>
			<EditIcon />
		</button>
	{/if}
	{#if page.data.user && !editing}
		<button
			onclick={() => dashboard_view.set(DASHBOARD_VIEW.SETTINGS)}
			title="settings"
			class="settings"
			class:active={dashboard_view.value === DASHBOARD_VIEW.SETTINGS}
		>
			<SettingsIcon />
		</button>
		<a href={resolve('logout')} title="logout" class="logout"><LogoutIcon /></a>
	{/if}
</div>
{#if !detail}
	<svelte:element this={page.data.user ? 'h1' : 'h2'} class="greeting">
		{greeting}
	</svelte:element>
{/if}

<style>
	hr {
		margin: 1rem var(--side-padding);
	}
	hr.detail {
		margin-block: -0.5rem 1.25rem;
	}
	div a.back {
		display: flex;
		align-items: center;
		width: auto;
		padding: 0;
		border: none;
		font:
			bold 0.875rem 'Courier New',
			monospace;
	}

	div {
		padding: 0 var(--side-padding);
		display: flex;
		flex-direction: row;
		column-gap: 1rem;
		min-height: 2.5rem;
		box-sizing: border-box;
	}

	div button:first-of-type {
		margin-left: auto;
	}

	.edit.active {
		cursor: not-allowed;
	}

	div button,
	div a {
		padding: 0.25rem;
		height: calc(24px + 0.5rem);
		width: calc(24px + 0.5rem);
		box-sizing: border-box;
		color: var(--blue);
		background-color: var(--offwhite);
		border: 1px solid var(--offwhite);
		background-color: none !important;
		transition: var(--color-transition);
	}

	div button.active {
		color: var(--offwhite);
		background-color: var(--blue);
		border-color: var(--blue);
	}

	@media (hover: hover) {
		div button:hover,
		div a:hover {
			color: var(--offwhite);
			background-color: var(--blue);
			border-color: var(--blue);
		}
	}

	div button.hidden {
		opacity: 0;
		pointer-events: none;
	}

	.greeting {
		margin: 0 var(--side-padding) 1.5rem var(--side-padding);
		font-size: 2.25rem;
	}
</style>
