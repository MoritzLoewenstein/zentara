<script module lang="ts">
	function formats(timeZone: string) {
		return {
			short: new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', timeZone }),
			date: new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone }),
			clock: new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone }),
			time: new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', timeZone })
		};
	}
	// Format wall times without shifting them into the browser's timezone.
	const recorded = formats('UTC');
	const berlin = formats('Europe/Berlin');
	const kilometers = new Intl.NumberFormat('en-GB', {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2
	});
</script>

<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import { activities as readActivities, activityUpdates } from './functions/activities.remote';
	import ExternalLink from './icons/ExternalLink.svelte';
	import StravaUpload from './StravaUpload.svelte';
	import { projectRoute } from './client/route_polyline';
	import Route from './Route.svelte';
	import { page_idx } from './client/page.svelte.js';

	type Batch = Awaited<ReturnType<typeof readActivities>>;
	const { initial }: { initial: Batch & { revision: string } } = $props();
	let activities = $state.raw(untrack(() => initial.items));
	let next = $state.raw(untrack(() => initial.next));
	let revision = untrack(() => initial.revision);
	const active = $derived(page_idx.value === 1);
	let pending = $state(false);
	let failed = $state(false);
	let sentinel = $state<HTMLDivElement>();
	const id = $derived(page.url.searchParams.get('activity'));
	let selected = $state.raw<Batch['items'][number]>();
	const avg = $derived(selected && average(selected));
	const updates = activityUpdates();
	let stale = $state(false);
	let reload = false;

	async function read(detail: string | null, after?: Batch['next']) {
		const request = readActivities(detail ? { detail } : { after: after ?? undefined });
		if (request.error || request.ready) await request.refresh();
		return await request;
	}

	async function load(replace = false) {
		if (pending) {
			reload ||= replace;
			return;
		}
		pending = true;
		failed = false;
		const detail = id;
		try {
			const batch = await read(detail, replace ? null : next);
			if (detail !== id) return;
			if (detail) selected = batch.items[0];
			else {
				activities = replace ? batch.items : [...activities, ...batch.items];
				next = batch.next;
				if (replace) stale = false;
			}
		} catch {
			failed = true;
			if (replace) stale = true;
		} finally {
			pending = false;
			if (reload || detail !== id) {
				reload = false;
				void load(true);
			}
		}
	}

	async function changed(change: Awaited<typeof updates>['change']) {
		if (!active || id || change === 'reset' || !activities.length || window.scrollY < 40) {
			stale = true;
			await load(true);
			return;
		}
		// Patch one loaded workout only if its position and pairing are unchanged.
		if (typeof change === 'object') {
			const item = activities.find((a) => a.stravaId === change.stravaId);
			if (item) {
				const updated = (await read(item.id).catch(() => null))?.items[0];
				if (!activities.includes(item)) return;
				if (
					updated &&
					item.startedAt === updated.startedAt &&
					item.polarRecordId === updated.polarRecordId
				) {
					activities = activities.map((a) => (a === item ? updated : a));
					return;
				}
			}
		}
		stale = true;
	}

	$effect(() => {
		const detail = id;
		untrack(() => {
			failed = false;
			selected = activities.find((a) => a.id === detail || (detail && a.polarRecordId === detail));
			if ((detail && !selected) || stale) void load(true);
		});
	});

	$effect(() => {
		const update = updates.current;
		if (!update || update.revision === revision) return;
		revision = update.revision;
		untrack(() => void changed(update.change));
	});

	$effect(() => {
		if (!active || !sentinel || !next || failed || pending || id) return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) void load();
			},
			{ rootMargin: '500px 0px' }
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	});

	function duration(seconds: number, compact = false) {
		const total = Math.round(seconds);
		const hours = Math.floor(total / 3600);
		const minutesSeconds = [Math.floor(total / 60) % 60, total % 60]
			.map((n) => String(n).padStart(2, '0'))
			.join(':');
		if (compact && !hours) return minutesSeconds;
		return `${compact ? hours : String(hours).padStart(2, '0')}:${minutesSeconds}`;
	}

	function sportLabel(sport: string | null) {
		return sport?.replace(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|_/g, ' ');
	}

	function average({ sport, distanceMeters, durationSeconds }: Batch['items'][number]) {
		if (
			distanceMeters === null ||
			distanceMeters <= 0 ||
			durationSeconds === null ||
			durationSeconds <= 0
		)
			return;
		if (sport?.endsWith('Run') || sport === 'Walk') {
			const pace = Math.round((durationSeconds * 1000) / distanceMeters);
			return {
				label: 'Avg pace',
				value: `${Math.floor(pace / 60)}:${String(pace % 60).padStart(2, '0')}`,
				unit: '/km'
			};
		}
		if (sport?.endsWith('Ride') || sport === 'Hike') {
			return {
				label: 'Avg speed',
				value: ((distanceMeters * 3.6) / durationSeconds).toFixed(1),
				unit: ' km/h'
			};
		}
	}
</script>

{#snippet activityTime(
	startedAt: string | null,
	localStart: string | null | undefined,
	detail = false
)}
	{@const start = localStart ? new Date(`${localStart}Z`) : startedAt && new Date(startedAt)}
	{#if start}
		{@const format = localStart ? recorded : berlin}
		{@const time =
			(detail ? format.clock : format.time).format(start) + (localStart ? '' : ' (Berlin)')}
		<time datetime={localStart ?? startedAt} title={detail ? undefined : time}>
			{detail ? `${format.date.format(start)} · ${time}` : format.short.format(start)}
		</time>
	{:else}Date unavailable{/if}
{/snippet}

{#snippet credit()}
	<a class="credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
		© OpenStreetMap contributors
	</a>
{/snippet}

<section aria-label="Activities">
	{#if updates.error}
		<p role="alert">
			Live updates unavailable. <button onclick={() => updates.reconnect().catch(console.error)}>
				Reconnect
			</button>
		</p>
	{/if}
	{#if active && stale && !id && activities.length && !failed && !pending}
		<button
			class="latest"
			onclick={() => {
				window.scrollTo(0, 0);
				void load(true);
			}}
		>
			↑ Show latest activities
		</button>
	{/if}
	{#if id}
		{#if selected}
			{@const route = selected.routePolyline && projectRoute(selected.routePolyline)}
			{@const direct = selected.polarId && /^\d+$/.test(selected.polarId)}
			{@const day = selected.localStart?.slice(0, 10).split('-').reverse().join('.')}
			<article>
				<header>
					<h1>{selected.name || sportLabel(selected.sport) || 'Training session'}</h1>
					{#if selected.sport && selected.name}{sportLabel(selected.sport)} ·
					{/if}
					{@render activityTime(selected.startedAt, selected.localStart, true)}
					{#if selected.city}
						· {selected.city}{/if}
					{#if selected.distanceMeters !== null || selected.durationSeconds !== null}
						<dl>
							{#if selected.distanceMeters !== null}
								<div>
									<dt>Distance</dt>
									<dd>
										{kilometers.format(selected.distanceMeters / 1000)}<small>&nbsp;km</small>
									</dd>
								</div>
							{/if}
							{#if selected.durationSeconds !== null}
								<div>
									<dt>Duration</dt>
									<dd>{duration(selected.durationSeconds, true)}</dd>
								</div>
							{/if}
							{#if avg}
								<div>
									<dt>{avg.label}</dt>
									<dd>{avg.value}<small>{avg.unit}</small></dd>
								</div>
							{/if}
						</dl>
					{/if}
				</header>
				{#if route}
					<figure><Route {route} detail />{@render credit()}</figure>
				{/if}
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
								: day
									? `https://flow.polar.com/training/day/${day}`
									: 'https://flow.polar.com/diary'}
							target="_blank"
							rel="noreferrer"
						>
							Polar Flow{direct ? '' : ' diary'}
							<ExternalLink />
						</a>{/if}
					{#if selected.polarRecordId && selected.polarId}
						{#key selected.polarRecordId}
							<StravaUpload
								recordId={selected.polarRecordId}
								paired={!!selected.stravaId}
								suggestedSport={selected.suggestedSport}
							/>
						{/key}
					{/if}
				</nav>
			</article>
		{:else if !pending && !failed}<p>Activity unavailable.</p>{/if}
	{:else if activities.length}
		{#if activities.some((a) => a.routePolyline)}{@render credit()}{/if}
		<ul>
			{#each activities as { id, startedAt, localStart, routePolyline, sport, distanceMeters, durationSeconds, name } (id)}
				{@const route = routePolyline && projectRoute(routePolyline)}
				<li>
					<a class="card" href={`${resolve('/')}?activity=${encodeURIComponent(id)}`}>
						{#if route}<Route {route} />{:else}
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
								{sport || distanceMeters !== null ? '· ' : ''}{@render activityTime(
									startedAt,
									localStart
								)}
							</span>
						</div>
					</a>
				</li>
			{/each}
		</ul>
		{#if next}<div bind:this={sentinel}></div>{/if}
	{:else if !pending && !failed}
		<p>No activities yet.</p>
	{/if}
	{#if pending}
		<p role="status">Loading activities…</p>
	{:else if failed}
		<p role="alert">
			Could not load activities. <button onclick={() => load(stale)}>Try again</button>
		</p>
	{/if}
</section>

<style>
	.latest {
		position: fixed;
		z-index: 6;
		top: 1rem;
		left: 50%;
		transform: translateX(-50%);
		width: max-content;
		max-width: 90%;
	}

	li {
		content-visibility: auto;
		contain-intrinsic-block-size: auto 16rem;
		aspect-ratio: 1;
		width: 100%;
	}

	ul {
		margin: 0;
		/* Keep the final row clear of the fixed page controls. */
		padding: 0 0 4rem;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
		gap: 1.5rem;
	}

	nav a {
		display: inline-flex;
		align-items: center;
		gap: 0.125rem;
		font:
			bold 0.8125rem 'Courier New',
			monospace;
		padding: 0.6rem 0;
		border-bottom: 2px solid;
	}
	article {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		color: var(--blue);
		font:
			0.875rem/1.3 'Courier New',
			monospace;
		max-width: 29rem;
		margin: 1.125rem auto 6rem;
		overflow-wrap: anywhere;
	}
	figure {
		margin: 0.625rem auto 0;
		width: min(100%, 25rem);
	}
	figure .credit {
		font-size: 0.625rem;
		margin: 0.625rem auto 0;
		opacity: 0.75;
	}
	.credit {
		display: block;
		width: fit-content;
		font:
			0.75rem 'Courier New',
			monospace;
		color: var(--blue);
		margin-block: 0.5rem;
	}
	header {
		container-type: inline-size;
	}
	h1 {
		font-size: clamp(1.625rem, 10.5cqi, 2.125rem);
		line-height: 1.2;
		margin: 0 0 0.375rem;
	}
	dl {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.75rem 0.5rem;
		margin: 1.375rem 0 0;
		padding: 1rem 0;
		border-block: 1px solid;
		font-size: 0.75rem;
	}
	dd {
		margin: 0;
		font-size: clamp(1rem, 7cqi, 1.4375rem);
		font-weight: bold;
	}
	dd small {
		font-size: 0.8125rem;
	}
	nav {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: clamp(0.5rem, 2vw, 1rem);
		flex-wrap: wrap;
		padding-top: 0.75rem;
	}
	@media (min-width: 22rem) {
		nav :global(.trigger) {
			padding-inline: 1rem;
		}
	}
	figure + nav {
		margin-top: 1.375rem;
		border-top: 1px solid;
	}
	@media (min-width: 48rem) {
		article:has(figure) {
			max-width: 56rem;
			grid-template-columns: minmax(0, 25rem) minmax(21rem, 1fr);
			column-gap: 2rem;
		}
		figure {
			grid-area: 1 / 1 / 3 / 2;
			align-self: center;
		}
		header {
			align-self: end;
		}
		nav {
			align-self: start;
		}
		figure + nav {
			margin-top: 0;
			border: none;
		}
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

	.details {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	.detail {
		white-space: nowrap;
	}
</style>
