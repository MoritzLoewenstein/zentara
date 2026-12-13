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
	const historyFailed = $derived(!history.pending && history.last?.outcome === 'failed');
	const automaticFailed = $derived(!automatic.pending && automatic.last?.outcome === 'failed');
</script>

<table>
	<caption>sync status</caption>
	<tbody>
		<tr>
			<th scope="row">connection</th><td>
				<span class="connected">connected</span>{#if accountName}
					· {accountName}{/if}
			</td>
		</tr>
		<tr><th scope="row">activities</th><td>{status.count.toLocaleString()}</td></tr>
		{#each ['history', 'automatic'] as kind (kind)}
			{@const sync = kind === 'history' ? history : automatic}
			{#if kind === 'history' || sync.pending || automaticFailed}
				<tr>
					<th scope="row">{kind === 'history' ? 'history import' : 'automatic sync'}</th>
					<td>
						{#if sync.retryAt}
							waiting to retry
						{:else if sync.pending === 'running'}
							<span class="running">{kind === 'history' ? 'importing…' : 'syncing…'}</span>
						{:else if sync.pending === 'queued'}
							queued
						{:else if sync.last?.outcome === 'failed'}
							<span class="failed">
								failed at <time datetime={sync.last.at}>{date.format(new Date(sync.last.at))}</time>
							</span>
						{:else}
							{sync.last ? 'complete' : 'not recorded'}
						{/if}
					</td>
				</tr>
				{#if sync.retryAt}
					<tr>
						<th scope="row">{kind} retry</th>
						<td>
							<time class="retry" datetime={sync.retryAt.toISOString()}>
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
{#if history.pending === 'queued'}
	<p>History import will start automatically.</p>
{:else if history.pending === 'running'}
	<p>You can close Settings. The import will continue in the background.</p>
{:else if historyFailed || (automaticFailed && provider === 'strava' && !history.pending)}
	<p>Some activities may be missing. Open manage → sync history to try again.</p>
{/if}
{#if history.retryAt || automatic.retryAt}
	<p>Zentara will retry automatically.</p>
{:else if automaticFailed && status.nextUpdate}
	<p>Zentara will try again at the next check.</p>
{/if}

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
	.connected::before,
	.running::before,
	.retry::before {
		content: '';
		display: inline-block;
		box-sizing: border-box;
		width: var(--status-dot-size);
		height: var(--status-dot-size);
		vertical-align: middle;
		border: 1px solid var(--blue);
		border-radius: 50%;
		background: var(--green);
		margin-right: 7px;
	}
	.running::before {
		background: var(--yellow);
	}
	.retry::before {
		background: var(--orange);
	}
	.failed {
		color: #a13c00;
	}
	p {
		font-size: 12px;
		line-height: 1.45;
		margin-top: 10px;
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
