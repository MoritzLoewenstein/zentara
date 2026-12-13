<script lang="ts">
	import { dev } from '$app/env';
	import RelativeTime from './RelativeTime.svelte';
	import type { OAuthProvider } from './server/oauth_connection';
	import type { getActivityStatus } from './server/activity_status';

	let {
		provider,
		accountName,
		status
	}: {
		provider: OAuthProvider;
		accountName: string;
		status: Awaited<ReturnType<typeof getActivityStatus>>[OAuthProvider];
	} = $props();

	const { history, automatic, lastSuccess } = $derived(status);
	const date = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
</script>

<table>
	<caption>sync status</caption>
	<tbody>
		<tr>
			<th scope="row">connection</th><td>
				<span class="indicator success">connected</span>{#if accountName}
					· {accountName}{/if}
			</td>
		</tr>
		<tr><th scope="row">activities</th><td>{status.count.toLocaleString()}</td></tr>
		{#each ['history', 'automatic'] as kind (kind)}
			{@const sync = kind === 'history' ? history : automatic}
			{#if kind === 'history' || sync.pending || sync.last?.outcome === 'failed'}
				<tr>
					<th scope="row">{kind === 'history' ? 'history import' : 'automatic sync'}</th>
					<td>
						{#if sync.retryAt}
							<span class="indicator retry">retry scheduled</span>
						{:else if sync.pending}
							<span class="indicator running">
								{kind === 'history' ? 'importing' : 'syncing'}<span class="dots" aria-hidden="true">
									...
								</span>
								{#if sync.progress}
									{@const { current, total } = sync.progress}
									{@const width = Math.max(2, String(total).length)}
									<span>
										({String(current).padStart(width, '0')}/{String(total).padStart(width, '0')})
									</span>
								{/if}
							</span>
						{:else if sync.last?.outcome === 'failed'}
							<span class="indicator failed">
								failed at <time datetime={sync.last.at}>{date.format(new Date(sync.last.at))}</time>
							</span>
						{:else}
							<span class="indicator" class:success={!!sync.last}>
								{sync.last ? 'complete' : 'not started'}
							</span>
						{/if}
					</td>
				</tr>
				{#if sync.retryAt}
					<tr>
						<th scope="row">{kind} retry</th>
						<td>
							<time datetime={sync.retryAt.toISOString()}>
								{date.format(sync.retryAt)}
							</time>
						</td>
					</tr>
				{/if}
			{/if}
		{/each}
		<tr>
			<th scope="row">last successful sync</th><td>
				{#if lastSuccess}
					<time datetime={lastSuccess}>{date.format(new Date(lastSuccess))}</time>
				{:else}
					none yet
				{/if}
			</td>
		</tr>
		<tr>
			<th scope="row">next update</th>
			<td>
				{#if provider === 'strava'}
					on activity changes
				{:else if status.nextUpdate}
					<RelativeTime at={status.nextUpdate} />
				{:else if dev}
					off in development
				{:else}
					schedule unavailable
				{/if}
			</td>
		</tr>
	</tbody>
</table>

<style>
	table {
		border: 1px solid var(--blue);
		background: var(--offwhite);
		font:
			14px/1.35 'Courier New',
			Courier,
			monospace;
	}
	caption {
		text-align: left;
		background: var(--blue);
		color: var(--offwhite);
		padding: 4px 10px;
		font-size: 12px;
		font-weight: bold;
		letter-spacing: 0.09em;
		text-transform: uppercase;
	}
	th,
	td {
		text-align: left;
		padding: 6px 10px;
		font: inherit;
		overflow-wrap: anywhere;
	}
	th {
		width: 42%;
		border-right: 1px solid var(--blue);
	}
	td {
		font-weight: bold;
	}
	time {
		display: inline-block;
	}
	tbody tr {
		border-bottom: none;
	}
	tr + tr > * {
		border-top: 1px dotted color-mix(in srgb, var(--blue) 55%, transparent);
	}
	.indicator::before {
		content: '';
		display: inline-block;
		box-sizing: border-box;
		width: var(--status-dot-size);
		height: var(--status-dot-size);
		vertical-align: middle;
		border: 1px solid var(--blue);
		border-radius: 50%;
		margin-right: 7px;
	}
	.success::before {
		background: var(--green);
	}
	.running::before {
		background: var(--yellow);
	}
	.dots {
		display: inline-block;
	}
	@media (prefers-reduced-motion: no-preference) {
		.dots {
			animation: progress 1.2s steps(3, jump-none) infinite;
		}
	}
	@keyframes progress {
		from {
			clip-path: inset(0 66.667% 0 0);
		}
		to {
			clip-path: inset(0);
		}
	}
	.retry::before {
		background: var(--orange);
	}
	.failed::before {
		background: #d53535;
	}
	.failed {
		color: #a13c00;
	}
	@media (max-width: 550px) {
		table {
			font-size: 12px;
		}
		th,
		td {
			padding: 6px 5px;
		}
	}
</style>
