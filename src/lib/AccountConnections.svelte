<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { flushSync, tick, untrack } from 'svelte';
	import polarflowLogo from './brands/polar_flow.svg';
	import stravaLogo from './brands/strava.svg';
	import { activityStatus } from './functions/activities.remote';
	import {
		deleteImportedActivities,
		disconnectProvider,
		resyncActivityHistory
	} from './functions/oauth.remote';
	import CloseIcon from './icons/CloseIcon.svelte';
	import ExternalLink from './icons/ExternalLink.svelte';
	import InfoDismissible from './InfoDismissible.svelte';
	import SyncStatus from './SyncStatus.svelte';
	import type { getOauthConnections, OAuthProvider } from './server/oauth_connection';

	const { oauthError, active }: { oauthError: string; active: boolean } = $props();
	const connections: Awaited<ReturnType<typeof getOauthConnections>> = $derived(
		page.data.oauth_connections ?? []
	);
	const providers = [
		{ id: 'polarflow', name: 'Polar Flow', logo: polarflowLogo },
		{ id: 'strava', name: 'Strava', logo: stravaLogo }
	] as const;
	let managing = $state<OAuthProvider | null>(null);
	let disconnecting = $state<OAuthProvider | null>(null);
	let disconnectResult = $state<Partial<Record<OAuthProvider, 'success' | 'error'>>>({});
	let confirmingDelete = $state<OAuthProvider | null>(null);
	const statuses = $derived(active ? activityStatus() : null);
	let syncState = $state<Record<OAuthProvider, 'idle' | 'submitting' | 'error'>>({
		polarflow: 'idle',
		strava: 'idle'
	});
	let deleteState = $state<Record<OAuthProvider, number | 'deleting' | 'error' | null>>({
		polarflow: null,
		strava: null
	});

	$effect(() => {
		if (!active) confirmingDelete = null;
		const snapshot = statuses?.current;
		if (!snapshot) return;
		// Only connection changes and removal of the last retained import affect navigation.
		const current = untrack(() => connections);
		const changed = providers.some(
			({ id }) => snapshot[id].connected !== current.some((c) => c.provider === id)
		);
		if (
			changed ||
			(!current.length &&
				untrack(() => page.data.activities.items.length) &&
				!snapshot.strava.count &&
				!snapshot.polarflow.count)
		) {
			void invalidate('app:integrations');
		}
	});

	async function syncHistory(provider: OAuthProvider) {
		confirmingDelete = null;
		deleteState[provider] = null;
		syncState[provider] = 'submitting';
		try {
			await resyncActivityHistory(provider);
			syncState[provider] = 'idle';
		} catch (error) {
			console.error(error);
			syncState[provider] = 'error';
		}
	}

	function setDeleteConfirmation(provider: OAuthProvider | null, trigger: HTMLElement) {
		const action = trigger.closest('.delete-action');
		flushSync(() => (confirmingDelete = provider));
		action?.querySelector('button')?.focus({ preventScroll: true });
	}

	function cancelDeleteOnEscape(event: KeyboardEvent & { currentTarget: HTMLButtonElement }) {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		setDeleteConfirmation(null, event.currentTarget);
	}

	async function deleteActivities(provider: OAuthProvider, trigger: HTMLButtonElement) {
		const action = trigger.closest('.delete-action');
		const manage = trigger.closest('.manage');
		confirmingDelete = null;
		delete disconnectResult[provider];
		deleteState[provider] = 'deleting';
		try {
			const deleted = await deleteImportedActivities(provider);
			deleteState[provider] = deleted;
			syncState[provider] = 'idle';
			if (!connections.length) void invalidate('app:integrations');
		} catch (error) {
			console.error(error);
			deleteState[provider] = 'error';
		} finally {
			await tick();
			if (
				active &&
				manage?.checkVisibility() &&
				(document.activeElement === document.body ||
					document.activeElement === manage?.closest('dialog'))
			) {
				const next = action?.isConnected
					? action.querySelector('button')
					: (manage.querySelector('button') ?? manage.closest('.provider')?.querySelector('a'));
				next?.focus({ preventScroll: true });
			}
		}
	}

	async function disconnect(provider: OAuthProvider, name: string) {
		confirmingDelete = null;
		if (!confirm(`Disconnect ${name}? Activities already imported will be kept.`)) return;
		disconnecting = provider;
		delete disconnectResult[provider];
		try {
			await disconnectProvider(provider);
			void invalidate('app:integrations');
			syncState[provider] = 'idle';
			deleteState[provider] = null;
			if (managing === provider) managing = null;
			disconnectResult[provider] = 'success';
		} catch (error) {
			console.error(error);
			disconnectResult[provider] = 'error';
		} finally {
			disconnecting = null;
		}
	}
</script>

<section class="connections" aria-label="Activity integrations">
	{#if statuses?.error}
		<p role="alert">
			Could not load sync status. <button
				onclick={() => statuses?.reconnect().catch(console.error)}
			>
				Try again
			</button>
		</p>
	{/if}
	{#each providers as { id, name, logo } (id)}
		{@const connection = connections.find((conn) => conn.provider === id)}
		{@const status = (statuses?.current ?? page.data.syncStatus)[id]}
		{@const canDelete = (status?.count ?? 0) > 0}
		<section class="provider" aria-labelledby={`integration-title-${id}`}>
			<div class="summary">
				<div>
					<h3 id={`integration-title-${id}`}><img src={logo} alt={name} /></h3>
					{#if !connection}
						<p class="connection-status">
							<span class="status-dot" aria-hidden="true"></span>not connected
						</p>
						{#if status && canDelete}
							<p>{status.count} imported {status.count === 1 ? 'activity' : 'activities'}</p>
						{/if}
					{/if}
				</div>
				{#if connection}
					<button
						class="btn-secondary"
						aria-label={`manage ${name}`}
						aria-expanded={managing === id}
						aria-controls={`integration-settings-${id}`}
						onclick={() => {
							confirmingDelete = null;
							managing = managing === id ? null : id;
						}}
					>
						manage <span aria-hidden="true">{managing === id ? '−' : '+'}</span>
					</button>
				{:else}
					<a
						class="btn btn-secondary"
						aria-label={`connect ${name} (opens in a new tab)`}
						href={resolve(`oauth/${id}/authorize`)}
						target="_blank"
						rel="noopener"
					>
						connect <span class="external-icon" aria-hidden="true"><ExternalLink /></span>
					</a>
				{/if}
				{#if connection}
					<div class="feedback" aria-live="polite">
						<SyncStatus provider={id} accountName={connection.accountName} {status} />
					</div>
				{/if}
				{#if !connection && disconnectResult[id] === 'success'}
					<div class="feedback">
						<InfoDismissible title={`${name} disconnected. Imported activities were kept.`} show />
					</div>
				{:else if oauthError === id}
					<div class="feedback">
						<InfoDismissible title={`Could not connect to ${name}. Try again.`} type="error" show />
					</div>
				{/if}
			</div>
			{#if connection || canDelete || deleteState[id] !== null}
				<div
					class="manage"
					class:joined={!!connection}
					id={`integration-settings-${id}`}
					hidden={!!connection && managing !== id}
				>
					{#if connection}
						<div class="setting">
							<div>
								<h4>activity history</h4>
								<p>Import all available activities in the background.</p>
							</div>
							<button
								class="btn-secondary"
								aria-label={`sync ${name} activity history`}
								disabled={!!status?.history.pending ||
									syncState[id] === 'submitting' ||
									disconnecting === id ||
									deleteState[id] === 'deleting'}
								onclick={() => syncHistory(id)}
							>
								{syncState[id] === 'submitting' ? 'queuing…' : 'sync history'}
							</button>
							{#if syncState[id] === 'error'}
								<div class="feedback">
									<InfoDismissible
										title="Could not start history sync. Try again."
										type="error"
										show
									/>
								</div>
							{/if}
						</div>
						<div class="setting">
							<div>
								<h4>connection</h4>
								<p>Previously imported activities are kept.</p>
							</div>
							<button
								class="btn-secondary"
								aria-label={`disconnect ${name}`}
								disabled={disconnecting !== null ||
									syncState[id] === 'submitting' ||
									deleteState[id] === 'deleting'}
								onclick={() => disconnect(id, name)}
							>
								{disconnecting === id ? 'disconnecting…' : 'disconnect'}
							</button>
							{#if disconnectResult[id] === 'error'}
								<div class="feedback">
									<InfoDismissible
										title={`Could not disconnect ${name}. Try again.`}
										type="error"
										show
									/>
								</div>
							{/if}
						</div>
					{/if}
					{#if canDelete || deleteState[id] !== null}
						<div class="setting">
							{#if canDelete || deleteState[id] === 'deleting'}
								<div>
									<h4>delete activities</h4>
									<p>Remove activities here. They will not be deleted on {name}.</p>
								</div>
								<div class="delete-action">
									{#if confirmingDelete === id}
										<div
											class="delete-confirmation"
											role="group"
											aria-label={`Confirm deletion of all activities imported from ${name}`}
										>
											<button
												class="btn-secondary btn-icon"
												aria-label={`cancel deletion of ${name} activities`}
												onclick={(event) => setDeleteConfirmation(null, event.currentTarget)}
												onkeydown={cancelDeleteOnEscape}
											>
												<span aria-hidden="true"><CloseIcon /></span>
											</button>
											<button
												class="btn-danger btn-icon"
												aria-label={`confirm deletion of all ${name} activities`}
												onclick={(event) => deleteActivities(id, event.currentTarget)}
												onkeydown={cancelDeleteOnEscape}
											>
												<svg
													aria-hidden="true"
													width="24"
													height="24"
													viewBox="0 0 24 24"
													fill="none"
													stroke="currentColor"
													stroke-width="2"
													stroke-linecap="round"
													stroke-linejoin="round"
												>
													<path d="m5 12 4 4 10-10" />
												</svg>
											</button>
										</div>
									{:else}
										<button
											class="btn-danger"
											aria-label={`delete activities imported from ${name}`}
											disabled={deleteState[id] === 'deleting' ||
												syncState[id] === 'submitting' ||
												disconnecting === id}
											onclick={(event) => setDeleteConfirmation(id, event.currentTarget)}
										>
											{deleteState[id] === 'deleting' ? 'deleting…' : 'delete activities'}
										</button>
									{/if}
								</div>
							{/if}
							{#if deleteState[id] === 'error' || typeof deleteState[id] === 'number'}
								<div class="feedback">
									<InfoDismissible
										title={deleteState[id] === 'error'
											? 'Could not delete activities. Try again.'
											: deleteState[id] === 0
												? 'No imported activities to delete.'
												: `Deleted ${deleteState[id]} ${deleteState[id] === 1 ? 'activity' : 'activities'}.`}
										type={deleteState[id] === 'error' ? 'error' : 'success'}
										show
									/>
								</div>
							{/if}
						</div>
					{/if}
				</div>
			{/if}
		</section>
	{/each}
</section>

<style>
	.connections {
		--status-dot-size: 13px;
		display: grid;
		gap: 1.375rem;
	}

	.provider + .provider {
		border-top: 2px dotted var(--blue);
		padding-top: 1.375rem;
	}

	.summary,
	.setting {
		align-items: center;
		gap: 0.625rem 1rem;
	}

	.summary {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		column-gap: 0.5rem;
	}

	.setting {
		--min-action-width: min(7rem, 48%);
		padding: 0.875rem;
		display: grid;
		grid-template-columns:
			minmax(min(16rem, 100% - var(--min-action-width) - 1rem), 1fr)
			minmax(var(--min-action-width), 11rem);
	}

	.setting > div > p {
		max-inline-size: 34ch;
	}

	.setting h4,
	.setting button {
		overflow-wrap: anywhere;
	}

	.setting button {
		padding-inline: 0.625rem;
	}

	.delete-action > button {
		inline-size: 100%;
	}

	.delete-confirmation {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.375rem;
	}

	.delete-confirmation button {
		padding-inline: 0;
	}

	.delete-confirmation .btn-danger {
		color: var(--blue);
	}

	@media (hover: hover) {
		.delete-confirmation .btn-danger:hover {
			border-color: var(--blue);
		}
	}

	h3,
	h4,
	p {
		margin: 0;
	}

	h3 img {
		display: block;
		width: auto;
		height: 1.5rem;
		max-width: 100%;
		object-fit: contain;
		object-position: left;
	}

	.connection-status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.2rem 0.375rem;
		margin-top: 0.5rem;
		font-size: 13px;
		line-height: 1;
	}

	.status-dot {
		box-sizing: border-box;
		flex-shrink: 0;
		width: var(--status-dot-size);
		height: var(--status-dot-size);
		border: 1px solid var(--blue);
		border-radius: 50%;
	}

	@media (max-width: 480px) {
		.setting {
			grid-template-columns: minmax(0, 1fr);
		}

		.setting > button,
		.delete-action {
			justify-self: start;
			inline-size: min(11rem, 100%);
		}
	}

	.manage {
		background: var(--offwhite);
		border: 1px solid var(--blue);
		margin-top: 0.625rem;
	}

	.manage.joined {
		border-top: none;
		margin-top: 0;
	}

	.setting + .setting {
		border-top: 1px dotted color-mix(in srgb, var(--blue) 55%, transparent);
	}

	.setting p,
	.connection-status + p {
		margin-top: 0.25rem;
		font-size: 13px;
	}

	.feedback {
		grid-column: 1 / -1;
		min-inline-size: 0;
	}

	.feedback:empty,
	.manage:has(> .setting:only-child > .feedback:only-child:empty),
	.setting:has(> .feedback:only-child:empty) {
		display: none;
	}

	button,
	a.btn {
		min-height: 44px;
	}

	.summary > button,
	.summary > a {
		font-size: 13px;
	}

	a.btn {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		box-sizing: border-box;
		background: transparent;
		color: var(--blue);
	}

	.external-icon {
		display: flex;
	}

	.external-icon :global(svg) {
		width: 1em;
		height: 1em;
	}

	@media (hover: hover) {
		a.btn:hover {
			background: var(--blue);
			color: var(--offwhite);
		}
	}
</style>
