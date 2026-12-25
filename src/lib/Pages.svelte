<script lang="ts">
	import { onMount } from 'svelte';
	import { dashboard_view, DASHBOARD_VIEW } from './client/dashboard.svelte.js';
	import ArrowIcon from './icons/ArrowIcon.svelte';
	import { page_idx } from './client/page.svelte.js';

	let { children, activity } = $props();

	let sliderEl = $state<HTMLDivElement>();
	const enabled = $derived(dashboard_view.value === DASHBOARD_VIEW.DASHBOARD);
	onMount(() => {
		page_idx.set(0);
	});

	$effect(() => {
		if (activity && sliderEl) sliderEl.scroll({ left: sliderEl.clientWidth, behavior: 'instant' });
	});

	$effect(() => {
		const slider = sliderEl;
		if (!slider) return;
		const observer = new ResizeObserver(([entry]) => {
			slider.style.blockSize = `${entry.target.getBoundingClientRect().height}px`;
		});
		const watchPage = () => {
			observer.disconnect();
			const index = Math.min(page_idx.value, slider.children.length - 1);
			page_idx.set(index);
			observer.observe(slider.children[index]);
		};
		watchPage();
		const pages = new MutationObserver(watchPage);
		pages.observe(slider, { childList: true });
		return () => {
			observer.disconnect();
			pages.disconnect();
		};
	});

	function move(step: number) {
		if (!enabled || !sliderEl) return;
		const index = page_idx.value + step;
		if (sliderEl.children[index]) sliderEl.scroll({ left: sliderEl.clientWidth * index });
		else triggerBounce(step < 0 ? 'left' : 'right');
	}

	function handleKeydown(ev: KeyboardEvent) {
		if (!enabled || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey)
			return;
		if (
			ev.target instanceof HTMLElement &&
			(ev.target.isContentEditable || ev.target.closest('input, textarea, select, dialog'))
		)
			return;
		if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
		ev.preventDefault();
		move(ev.key === 'ArrowLeft' ? -1 : 1);
	}

	function triggerBounce(direction: 'left' | 'right') {
		const OVERSCROLL_PX = 50;
		if (!sliderEl || sliderEl.style.transform !== '') return;

		const transformValue =
			direction === 'left' ? `translateX(${OVERSCROLL_PX}px)` : `translateX(-${OVERSCROLL_PX}px)`;

		sliderEl.style.transform = transformValue;
		setTimeout(() => {
			if (sliderEl) sliderEl.style.transform = '';
		}, 100);
	}
</script>

<svelte:document onkeydown={handleKeydown} />
<main>
	<div
		class="slider"
		class:locked={!enabled}
		bind:this={sliderEl}
		onscroll={({ currentTarget }) => {
			page_idx.set(Math.max(0, Math.round(currentTarget.scrollLeft / currentTarget.clientWidth)));
		}}
	>
		{@render children?.()}
	</div>

	<div class="pagination" class:visible={enabled} inert={!enabled}>
		<div></div>
		<button aria-label="Previous Page" onclick={() => move(-1)}>
			<ArrowIcon />
		</button>
		<button aria-label="Next Page" onclick={() => move(1)}>
			<ArrowIcon />
		</button>
	</div>
</main>

<style>
	main {
		overflow: clip;
		& > .slider {
			display: flex;
			flex-direction: row;
			align-items: start;
			transition: transform 0.4s ease-out;
			overflow-x: scroll;
			overflow-y: hidden;
			scroll-snap-type: x mandatory;
			scrollbar-width: none;
			scroll-behavior: smooth;
			&.locked {
				overflow-x: hidden;
			}
		}

		& > .pagination {
			position: fixed;
			/* horizontal center of save dashboard dialog */
			bottom: 3.4375rem;
			left: 50%;
			transform: translateX(-50%);
			display: flex;
			flex-direction: row;
			align-items: center;
			column-gap: 1rem;
			opacity: 0;
			pointer-events: none;
			transition: opacity ease-out 0.2s;

			&.visible {
				opacity: 1;
				pointer-events: all;
			}

			@media (hover: none) {
				opacity: 0 !important;
				pointer-events: none !important;
			}

			& > button,
			& > div {
				height: 2rem;
				width: 2rem;
				background-color: var(--offwhite);
				box-shadow: 0 0 0 0.5rem var(--offwhite);
				border: 2px solid var(--blue);
				box-sizing: border-box;
				padding: 0;
			}

			& > button {
				display: grid;
				place-items: center;
				transition: transform 0.1s ease-out;
				transition-delay: 2s;
				:global(& > svg) {
					color: var(--blue);
				}
				&:first-of-type {
					order: 0;
					transform: translateX(calc(100% + 1rem));
					:global(& > svg) {
						transform: rotate(180deg);
					}
				}

				&:last-of-type {
					order: 2;
					transform: translateX(calc(-100% - 1rem));
				}
			}

			& > div {
				order: 1;
				z-index: 5;
				position: relative;

				&::before {
					content: '';
					position: absolute;
					top: 50%;
					left: 50%;
					transform: translateX(-50%) translateY(-50%);
					width: 1rem;
					height: 1rem;
					border-radius: 50%;
					background-color: var(--blue);
				}

				@media (hover: hover) {
					&:hover ~ button {
						transform: translateX(0) !important;
						transition-delay: 0s;
					}
				}
			}
		}
	}
</style>
