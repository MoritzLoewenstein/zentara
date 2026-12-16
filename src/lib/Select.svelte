<script lang="ts" generics="T extends string">
	import type { Snippet } from 'svelte';
	import ArrowIcon from './icons/ArrowIcon.svelte';

	let {
		label,
		value = $bindable(),
		disabled = false,
		onchange,
		children
	}: {
		label: string;
		value: T;
		disabled?: boolean;
		onchange?: () => void;
		children: Snippet;
	} = $props();
</script>

<label>
	{label}
	<select bind:value {disabled} {onchange}>
		{@render children()}
	</select>
	<span aria-hidden="true"><ArrowIcon /></span>
</label>

<style>
	label {
		display: grid;
		row-gap: 0.35rem;
		min-width: 0;
		font-size: 0.875rem;
	}
	select,
	span {
		grid-area: 2 / 1;
	}
	select {
		appearance: none;
		font: inherit;
		color: inherit;
		background: var(--offwhite);
		border: 1px solid;
		border-radius: 0;
		min-width: 0;
		width: 100%;
		height: 2.25rem;
		padding-inline: 0.5rem 2rem;
		text-overflow: ellipsis;
	}
	span {
		place-self: center end;
		margin-inline-end: 0.25rem;
		line-height: 0;
		transform: rotate(90deg);
		pointer-events: none;
	}
</style>
