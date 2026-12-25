<script lang="ts">
	import { page } from '$app/state';
	import { dashboard_view, DASHBOARD_VIEW } from './client/dashboard.svelte.js';
	import { replaceState } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import CloseIcon from './icons/CloseIcon.svelte';
	import UserInviteSection from './UserInviteSection.svelte';
	import RecoveryCodeSection from './RecoveryCodeSection.svelte';
	import DatabaseBackupSection from './DatabaseBackupSection.svelte';
	import AccountConnections from './AccountConnections.svelte';

	const userTabs = ['account', 'integrations', 'security'] as const;
	type Tab = (typeof userTabs)[number] | 'admin';
	const tabs: readonly Tab[] = $derived(
		page.data.user.is_admin ? [...userTabs, 'admin'] : userTabs
	);
	let activeTab = $state<Tab>('account');
	let oauthError = $state('');
	let dismissedCodes = $state.raw<string[] | undefined>(undefined);
	let dialog: HTMLDialogElement;

	onMount(() => {
		const url = new URL(page.url.href);
		const success = url.searchParams.get('oauth_success');
		const error = url.searchParams.get('oauth_error');
		if (error === 'polarflow' || error === 'strava') oauthError = error;
		if (success !== 'polarflow' && success !== 'strava' && !oauthError) return;
		activeTab = 'integrations';
		dashboard_view.set(DASHBOARD_VIEW.SETTINGS);
		url.searchParams.delete('oauth_success');
		url.searchParams.delete('oauth_error');
		replaceState(url, page.state);
	});

	$effect(() => {
		if (dashboard_view.value === DASHBOARD_VIEW.SETTINGS) {
			dialog.showModal();
			untrack(() => focusTab(activeTab));
		} else {
			dialog.close();
		}
	});

	function closeSettings() {
		dashboard_view.set(DASHBOARD_VIEW.DASHBOARD);
		activeTab = 'account';
		oauthError = '';
		// The last action result can outlive the dialog. Do not show its codes again.
		dismissedCodes = page.form?.recovery_codes;
	}

	function focusTab(tab: Tab) {
		const button = dialog.querySelector<HTMLButtonElement>(`#settings-tab-${tab}`);
		button?.focus({ preventScroll: true });
		button?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function navigateTabs(event: KeyboardEvent, index: number) {
		let next;
		switch (event.key) {
			case 'ArrowLeft':
				next = (index + tabs.length - 1) % tabs.length;
				break;
			case 'ArrowRight':
				next = (index + 1) % tabs.length;
				break;
			case 'Home':
				next = 0;
				break;
			case 'End':
				next = tabs.length - 1;
				break;
			default:
				return;
		}
		event.preventDefault();
		activeTab = tabs[next];
		focusTab(activeTab);
	}

	const recoveryCodes = $derived(
		page.form?.registered || page.form?.recovery_codes === dismissedCodes
			? []
			: (page.form?.recovery_codes ?? [])
	);
</script>

<dialog bind:this={dialog} onclose={closeSettings} aria-label="settings">
	<div class="wrapper">
		<header>
			<div class="tabs" role="tablist" aria-label="Settings sections" tabindex="-1">
				{#each tabs as tab, index (tab)}
					<button
						id={`settings-tab-${tab}`}
						role="tab"
						aria-controls={`settings-panel-${tab}`}
						aria-selected={activeTab === tab}
						tabindex={activeTab === tab ? 0 : -1}
						onclick={() => (activeTab = tab)}
						onkeydown={(event) => navigateTabs(event, index)}
					>
						{tab}
					</button>
				{/each}
			</div>
			<button class="close" title="close settings" onclick={() => dialog.close()}>
				<CloseIcon />
			</button>
		</header>
		{#each tabs as tab (tab)}
			<div
				class="panel"
				id={`settings-panel-${tab}`}
				role="tabpanel"
				aria-labelledby={`settings-tab-${tab}`}
				tabindex="0"
				hidden={activeTab !== tab}
			>
				{#if tab === 'account'}
					<label>
						email (readonly)
						<input type="text" readonly value={page.data.user.email} disabled />
					</label>
					<label>
						role (readonly)
						<input
							type="text"
							readonly
							value={page.data.user.is_admin ? 'admin' : 'user'}
							disabled
						/>
					</label>
				{:else if tab === 'integrations'}
					<AccountConnections
						{oauthError}
						active={activeTab === 'integrations' &&
							dashboard_view.value === DASHBOARD_VIEW.SETTINGS}
					/>
				{:else if tab === 'security'}
					<RecoveryCodeSection
						recovery_codes={recoveryCodes}
						recovery_code_count={page.data.recovery_code_count}
						with_creation={true}
					/>
				{:else}
					<UserInviteSection />
					<DatabaseBackupSection />
				{/if}
			</div>
		{/each}
	</div>
</dialog>

<style>
	dialog {
		--tab-inline-padding: clamp(0.4rem, 2vw, 1rem);
		box-sizing: border-box;
		width: min(720px, calc(100% - 2rem));
		height: min(38rem, calc(100dvh - 2rem));
		padding: 0;
		overflow: hidden;
	}

	.wrapper {
		box-sizing: border-box;
		height: 100%;
		display: flex;
		flex-direction: column;
	}

	header {
		display: flex;
	}

	header::after {
		content: '';
		flex: 1 0 0.5rem;
		border-bottom: 1px dotted var(--blue);
	}

	button.close {
		order: 1;
		flex-shrink: 0;
		min-height: 44px;
		line-height: 0;
		border-top: 0;
		border-right: 0;
	}

	.tabs {
		display: flex;
		overflow-x: auto;
	}

	.tabs button {
		flex-shrink: 0;
		background: transparent;
		color: var(--blue);
		border: 1px solid var(--blue);
		border-top: 0;
		min-height: 44px;
		padding-inline: var(--tab-inline-padding);
		transition: none;
	}

	.tabs button:first-child {
		border-inline-start: 0;
	}

	.tabs button:not(:last-child) {
		margin-inline-end: -1px;
	}

	@media (hover: hover) {
		.tabs button[aria-selected='false']:hover {
			background: var(--offwhite);
		}
	}

	.tabs button[aria-selected='true'] {
		border-bottom-color: transparent;
		cursor: default;
	}

	.tabs button:focus-visible {
		outline: 2px solid var(--turqoise);
		outline-offset: -3px;
	}

	.panel:not([hidden]) {
		display: grid;
		align-content: start;
		gap: 1rem;
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: clamp(0.75rem, 3vw, 1.5rem) var(--tab-inline-padding);
	}

	label {
		display: flex;
		flex-direction: column;
		font-size: 14px;
	}
</style>
