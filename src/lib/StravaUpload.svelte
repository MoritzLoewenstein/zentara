<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import Modal from './Modal.svelte';
	import ProgressDots from './ProgressDots.svelte';
	import Select from './Select.svelte';
	import { stravaGear, uploadToStrava } from './functions/activities.remote';
	import { equipment, sports, type Sport } from './shared/upload';
	import type { getOauthConnections } from './server/oauth_connection';

	const {
		recordId,
		paired,
		suggestedSport
	}: { recordId: string; paired: boolean; suggestedSport?: Sport | '' } = $props();
	const connections: Awaited<ReturnType<typeof getOauthConnections>> = $derived(
		page.data.oauth_connections ?? []
	);
	const account = $derived(connections.find((c) => c.provider === 'strava'));
	let open = $state(false);
	let sport = $derived(suggestedSport ?? '');
	let gearId = $state('');
	let busy = $state(false);
	let result = $state<Awaited<ReturnType<typeof uploadToStrava>>>();
	const locked = $derived(!!result?.id || result?.checkStrava);
	const gear = $derived(
		open && sport && account?.canUpload && !paired && !locked ? stravaGear() : null
	);

	async function upload() {
		if (!sport || busy || paired || locked || !gear?.current) return;
		busy = true;
		result = undefined;
		try {
			result = await uploadToStrava({ recordId, sport, gearId });
		} catch {
			result = {
				message: 'Could not confirm upload. Check Strava before retrying.',
				checkStrava: true
			};
		} finally {
			busy = false;
		}
	}
</script>

{#if !paired && !locked && connections.some((c) => c.provider === 'polarflow')}
	<button class="trigger btn-secondary" aria-haspopup="dialog" onclick={() => (open = true)}>
		{#if busy}uploading<ProgressDots />{:else}upload to strava{/if}
	</button>
{/if}
<Modal title="strava upload" {open} onclose={() => (open = false)}>
	{#if !paired && !locked}
		<div class="upload">
			{#if account?.canUpload}
				<Select label="sport" disabled={busy} bind:value={sport} onchange={() => (gearId = '')}>
					<option value="" disabled>Select sport</option>
					{#each sports as value (value)}<option {value}>
							{value.replace(/([a-z])([A-Z])/g, '$1 $2')}
						</option>{/each}
				</Select>
				<Select label="gear" disabled={busy || !gear?.current} bind:value={gearId}>
					<option value="">{gear?.loading ? 'Loading…' : 'Strava default'}</option>
					<option value="none">No gear</option>
					{#if sport && gear?.current}
						{#each gear.current[equipment(sport)] as item (item.id)}<option value={item.id}>
								{item.name}
							</option>{/each}
					{/if}
				</Select>
				{#if gear?.error}<span>
						Gear unavailable. <button class="btn-secondary" onclick={() => gear?.refresh()}>
							Retry
						</button>
					</span>{/if}
				<small>Shares GPS and available heart rate data using your Strava privacy settings.</small>
				<button aria-live="polite" disabled={!sport || busy || !gear?.current} onclick={upload}>
					{#if busy}uploading<ProgressDots />{:else}{result ? 'retry' : 'upload'}{/if}
				</button>
			{:else}
				<a href={`${resolve('/oauth/strava/authorize')}?upload`} data-sveltekit-reload>
					{account ? 'Authorize Strava uploads' : 'Connect Strava to upload'} →
				</a>
			{/if}
		</div>
	{:else if !result}
		<p role="status">
			{#if busy}uploading<ProgressDots />{:else}This activity is already on Strava.{/if}
		</p>
	{/if}
	{#if open && result}{@render feedback()}{/if}
</Modal>
{#if !open && result}{@render feedback()}{/if}

{#snippet feedback()}
	{#if result}
		<p role={result.id ? 'status' : 'alert'}>
			{result.message}
			{#if result.id && (open || !paired)}<a
					href={`https://www.strava.com/activities/${result.id}`}
					target="_blank"
					rel="noreferrer"
				>
					View on Strava ↗
				</a>{/if}
		</p>
	{/if}
{/snippet}

<style>
	button {
		appearance: none;
	}
	.trigger,
	.upload button {
		min-height: 44px;
		font-size: 13px;
	}
	.trigger {
		padding-inline: 0.5rem;
	}
	.upload {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
	}
	p {
		margin: 0;
		line-height: 1.5;
	}
	.upload button {
		justify-self: end;
	}
	button:disabled {
		opacity: 0.55;
		cursor: default;
	}
	small {
		line-height: 1.4;
	}
</style>
