<script module lang="ts">
	const date = new Intl.DateTimeFormat('en-GB', {
		day: '2-digit',
		month: '2-digit',
		timeZone: 'Europe/Berlin'
	});
	const startTime = new Intl.DateTimeFormat('en-GB', {
		timeStyle: 'medium',
		timeZone: 'Europe/Berlin'
	});
	const kilometers = new Intl.NumberFormat('en-GB', {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2
	});
</script>

<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { page_idx } from './client/page.svelte.js';
	import ExternalLink from './icons/ExternalLink.svelte';
	import { routeSvgPoints } from './client/route_polyline';
	import type { getActivities } from './server/activity_sync';

	const activities: Awaited<ReturnType<typeof getActivities>> = $derived(
		page.data.activities ?? []
	);
	const id = $derived(page.url.searchParams.get('activity'));
	const selected = $derived(id && activities.find((a) => a.id === id || a.polarRecordId === id));
	$effect(() => {
		if (id) page_idx.set(1);
	});

	function duration(seconds: number) {
		const total = Math.round(seconds);
		return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
			.map((n) => String(n).padStart(2, '0'))
			.join(':');
	}

	function sportLabel(sport: string | null) {
		return sport?.replace(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|_/g, ' ');
	}
</script>

{#snippet route(points: string)}
	<svg viewBox="0 0 100 100" role="img" aria-label="Strava route">
		<polyline {points} />
	</svg>
{/snippet}

<section aria-label="Activities">
	{#if id}
		<a class="back" href={resolve('/')}>← All activities</a>
		{#if selected}
			{@const points = selected.routePolyline && routeSvgPoints(selected.routePolyline)}
			{@const start = selected.startedAt && new Date(selected.startedAt)}
			{@const direct = selected.polarId && /^\d+$/.test(selected.polarId)}
			<article>
				{#if points}{@render route(points)}{/if}
				<div>
					<h2>{selected.name || sportLabel(selected.sport) || 'Training session'}</h2>
					{#if start}<time datetime={selected.startedAt}>
							{start.toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'Europe/Berlin' })} ·
							{startTime.format(start)} (Berlin)
						</time>{:else}Date unavailable{/if}
					<dl>
						{#if selected.sport && selected.name}<dt>Sport</dt>
							<dd>{sportLabel(selected.sport)}</dd>{/if}
						{#if selected.distanceMeters !== null}<dt>Distance</dt>
							<dd>{kilometers.format(selected.distanceMeters / 1000)} km</dd>{/if}
						{#if selected.durationSeconds !== null}<dt>Duration</dt>
							<dd>{duration(selected.durationSeconds)}</dd>{/if}
					</dl>
					<nav aria-label="Activity sources">
						{#if selected.stravaId}<a
								href={`https://www.strava.com/activities/${selected.stravaId}`}
								target="_blank"
								rel="noreferrer"
							>
								Strava <ExternalLink />
							</a>{/if}
						{#if selected.polarRecordId}<a
								href={direct
									? `https://flow.polar.com/training/analysis/${selected.polarId}`
									: 'https://flow.polar.com/diary'}
								target="_blank"
								rel="noreferrer"
							>
								Polar Flow{direct ? '' : ' diary'}
								<ExternalLink />
							</a>{/if}
					</nav>
				</div>
			</article>
		{:else}<p>Activity unavailable.</p>{/if}
	{:else if activities.length}
		<ul>
			{#each activities as { id, startedAt, routePolyline, sport, distanceMeters, durationSeconds, name } (id)}
				{@const start = startedAt ? new Date(startedAt) : null}
				{@const points = routePolyline && routeSvgPoints(routePolyline)}
				<li>
					<a class="card" href={`${resolve('/')}?activity=${encodeURIComponent(id)}`}>
						{#if points}{@render route(points)}{:else}
							<div class="summary">
								{name || sportLabel(sport) || 'Training session'}
								{#if durationSeconds !== null}<strong>{duration(durationSeconds)}</strong>{/if}
							</div>
						{/if}
						<div class="details">
							{sportLabel(sport) ?? ''}
							{#if distanceMeters !== null}
								<span class="detail">
									{sport ? '· ' : ''}{kilometers.format(distanceMeters / 1_000)} km
								</span>
							{/if}
							<span class="detail">
								{sport || distanceMeters !== null ? '· ' : ''}{#if start}
									<time datetime={startedAt} title={`${startTime.format(start)} (Europe/Berlin)`}>
										{date.format(start)}
									</time>
								{:else}Date unavailable{/if}
							</span>
						</div>
					</a>
				</li>
			{/each}
		</ul>
	{:else}
		<p>No activities yet.</p>
	{/if}
</section>

<style>
	ul {
		margin: 0;
		/* Keep the final row clear of the fixed page controls. */
		padding: 0 0 4rem;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
		gap: 1.5rem;
	}

	.back,
	nav a {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font:
			bold 1rem 'Courier New',
			monospace;
		padding: 0.6rem 0;
		border-bottom: 2px solid;
	}
	article {
		display: flex;
		flex-wrap: wrap;
		gap: 2rem;
		align-items: center;
		color: var(--blue);
		font:
			1rem 'Courier New',
			monospace;
		max-width: 56rem;
		margin: 2rem auto;
		overflow-wrap: anywhere;
	}
	article > div {
		flex: 1 1 19rem;
		min-width: 0;
	}
	article svg {
		width: min(100%, 25rem);
		aspect-ratio: 1;
		stroke-width: 1.2;
	}
	h2 {
		font-size: 2rem;
		margin: 0 0 0.5rem;
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		row-gap: 0.8rem;
		padding: 1.4rem 0;
		border-block: 1px solid;
	}
	dl:empty {
		display: none;
	}
	dd {
		text-align: right;
		font-weight: bold;
	}
	nav {
		display: flex;
		gap: 1rem;
		flex-wrap: wrap;
		margin-top: 1rem;
	}
	.summary {
		align-self: center;
		font-size: 1.125rem;
		overflow-wrap: anywhere;
		max-width: 100%;
	}
	strong {
		display: block;
		font-size: 2rem;
		margin-top: 0.5rem;
	}
	.card {
		width: 100%;
		grid-template-columns: minmax(0, 1fr);
		box-sizing: border-box;
		aspect-ratio: 1;
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		justify-items: center;
		min-inline-size: 0;
		padding: 0.5rem;
		border-bottom: 2px solid var(--blue);
		color: var(--blue);
		font:
			0.8125rem 'Courier New',
			Courier,
			monospace;
		text-align: center;
	}

	svg {
		width: 100%;
		height: 100%;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.details {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	.detail {
		white-space: nowrap;
	}
</style>
