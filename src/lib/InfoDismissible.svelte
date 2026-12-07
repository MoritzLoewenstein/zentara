<script lang="ts">
	import CloseIcon from './icons/CloseIcon.svelte';
	import { slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	let {
		title,
		type = 'success',
		show
	}: {
		title: string;
		type?: 'success' | 'error';
		show: boolean;
	} = $props();

	let dismissed = $state(false);
</script>

{#if show && !dismissed}
	<p
		class:success={type === 'success'}
		class:error={type === 'error'}
		transition:slide={{ easing: cubicOut }}
	>
		<span role={type === 'error' ? 'alert' : 'status'}>{title}</span><button
			class="btn-small btn-icon btn-secondary"
			type="button"
			aria-label="dismiss message"
			onclick={() => (dismissed = true)}
		>
			<span aria-hidden="true"><CloseIcon /></span>
		</button>
	</p>
{/if}

<style>
	p {
		display: flex;
		flex-direction: row;
		column-gap: 1rem;
		align-items: center;
		font-size: 14px;
		inline-size: fit-content;
		max-inline-size: 100%;
		box-sizing: border-box;
		margin: 0;
		padding: 0.25rem 0.5rem;

		&.success {
			background: var(--green);
			border: 2px solid var(--green);
		}

		&.error {
			background: var(--orange);
			border: 2px solid var(--orange);
		}
	}

	p > span {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	button {
		flex: none;
	}
</style>
