<script lang="ts">
	import { page } from '$app/state';
	import { dashboard_view, DASHBOARD_VIEW } from './client/dashboard.svelte.js';
	import Modal from './Modal.svelte';
	import UserInviteSection from './UserInviteSection.svelte';
	import RecoveryCodeSection from './RecoveryCodeSection.svelte';

	// Enhanced actions can update page.form after the dashboard has mounted.
	let codes = $state.raw<string[]>([]);
	$effect(() => {
		if (page.form?.registered) {
			codes = page.form.recovery_codes;
			dashboard_view.set(DASHBOARD_VIEW.INTRO);
		}
	});
</script>

<Modal
	title="intro"
	open={dashboard_view.value === DASHBOARD_VIEW.INTRO}
	onclose={() => {
		codes = [];
		dashboard_view.set(DASHBOARD_VIEW.DASHBOARD);
	}}
>
	<RecoveryCodeSection recovery_codes={codes} recovery_code_count={page.data.recovery_code_count} />
	{#if page.data.user.is_admin}
		<UserInviteSection />
	{/if}
</Modal>
