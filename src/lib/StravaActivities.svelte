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
	import { routeSvgPoints } from './client/route_polyline';
	import type { getStravaActivities } from './server/activity_sync';

	const stravaActivities: Awaited<ReturnType<typeof getStravaActivities>> = $derived(
		page.data.strava_activities ?? []
	);
	const activities = $derived(
		stravaActivities.flatMap((activity) => {
			const points = activity.routePolyline && routeSvgPoints(activity.routePolyline);
			return points ? [{ ...activity, points }] : [];
		})
	);
</script>

<section aria-label="Strava activities">
	{#if activities.length}
		<ul>
			{#each activities as { id, startedAt, points, sport, distanceMeters } (id)}
				{@const start = startedAt ? new Date(startedAt) : null}
				<li>
					<svg viewBox="0 0 100 100" role="img" aria-label="Strava route">
						<polyline {points} />
					</svg>
					<div class="details">
						{#if sport}{sport.replace(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g, ' ')}{/if}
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
				</li>
			{/each}
		</ul>
	{:else}
		<p>No Strava routes yet.</p>
	{/if}
</section>

<style>
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
		gap: 1.5rem;
		/* Leave room below the scrollable grid for the fixed page controls. */
		max-block-size: max(14rem, calc(100dvh - 17rem));
		overflow-y: auto;
	}

	li {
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
