<script lang="ts">
	import { VectorTile } from '@mapbox/vector-tile';
	import { PbfReader } from 'pbf';
	import type { projectRoute } from './client/route_polyline';

	const id = $props.id();
	let {
		route,
		detail = false
	}: { route: NonNullable<ReturnType<typeof projectRoute>>; detail?: boolean } = $props();
	let visible = $state(false);

	function observe(node: SVGSVGElement) {
		const observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
		observer.observe(node);
		return () => observer.disconnect();
	}

	async function streets(url: string, signal: AbortSignal) {
		const response = await fetch(url, { signal, referrerPolicy: 'no-referrer' });
		if (!response.ok) return;
		const data = new Uint8Array(await response.arrayBuffer());
		const roads = new VectorTile(new PbfReader(data)).layers.roads;
		if (!roads) return;
		let path = '';
		for (let i = 0; i < roads.length; i++) {
			const road = roads.feature(i);
			if (road.type !== 2 || road.properties.kind === 'rail') continue;
			for (const line of road.loadGeometry()) {
				path += 'M' + line.map(({ x, y }) => `${x},${y}`).join(' ');
			}
		}
		return { path, extent: roads.extent };
	}

	let tiles = $state.raw<((typeof route.tiles)[number] & { path: string; extent: number })[]>([]);
	$effect(() => {
		tiles = [];
		if (!visible) return;
		const controller = new AbortController();
		for (const tile of route.tiles) {
			streets(tile.url, controller.signal)
				.then((roads) => {
					if (roads && !controller.signal.aborted) tiles = [...tiles, { ...tile, ...roads }];
				})
				.catch(() => {
					// Missing or invalid tiles leave the route visible on its own.
				});
		}
		return () => controller.abort();
	});
</script>

<svg
	{@attach observe}
	class:detail
	viewBox="0 0 100 100"
	role="img"
	aria-label="Activity route"
	fill="none"
	stroke="currentColor"
	stroke-linecap="round"
	stroke-linejoin="round"
>
	{#if tiles.length}
		<defs>
			<filter id="blur-{id}" filterUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">
				<feGaussianBlur stdDeviation="4" />
			</filter>
			<mask id="corridor-{id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
				<polyline points={route.points} stroke="white" stroke-width="15" filter="url(#blur-{id})" />
			</mask>
		</defs>
		<g mask="url(#corridor-{id})" opacity="0.23">
			{#each tiles as { x, y, size, path, extent } (x + ',' + y)}
				<svg {x} {y} width={size} height={size} viewBox="0 0 {extent} {extent}" overflow="hidden">
					<path d={path} stroke-width={(0.32 * extent) / size} />
				</svg>
			{/each}
		</g>
	{/if}
	<polyline points={route.points} stroke-width={detail ? 1.2 : 2} />
</svg>

<style>
	svg[role] {
		width: 100%;
		height: 100%;
	}
	svg.detail {
		display: block;
		height: auto;
		aspect-ratio: 1;
	}
</style>
