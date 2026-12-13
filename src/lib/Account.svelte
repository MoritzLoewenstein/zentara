<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';

	let email = $state('');
	const account = $derived(page.data.account);
	// Plain POSTs replace the query string, so prefer the failed action's form.
	const mode = $derived(page.form?.code?.replace(/_validation$/, '') ?? account?.code);
</script>

<main>
	{#if mode === 'unauthorized'}
		<h1>login</h1>
		<form method="POST" action="?/login" use:enhance>
			<label>
				email
				<input
					name="email"
					type="email"
					placeholder="max.mustermann@example.org"
					autocomplete="email"
					required
					bind:value={email}
				/>
			</label>
			<label>
				password
				<input
					name="password"
					type="password"
					placeholder="********"
					autocomplete="current-password"
					required
				/>
			</label>
			{#if page.form?.code === 'unauthorized_validation'}
				<p class="notice-validation">{page.form.message}</p>
			{/if}
			<button>Log in</button>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve cant use here because of search param -->
			<a href="/?recovery_code=">forgot password?</a>
		</form>
	{:else if mode === 'register'}
		<h1>register</h1>
		<form method="POST" action="?/register" use:enhance>
			<label>
				email
				<input
					name="email"
					type="email"
					placeholder="max.mustermann@example.org"
					autocomplete="email"
					required
					bind:value={email}
				/>
			</label>
			<label>
				password
				<input
					name="password"
					type="password"
					placeholder="********"
					autocomplete="new-password"
					required
				/>
			</label>
			{#if page.form?.code === 'register_validation'}
				<p class="notice-validation">{page.form.message}</p>
			{/if}
			<button>register</button>
		</form>
	{:else if mode === 'recovery_code'}
		<h1>account recovery</h1>
		<form method="POST" action="?/recovery_code" use:enhance>
			<label>
				email
				<input
					name="email"
					type="email"
					placeholder="max.mustermann@example.org"
					autocomplete="email"
					required
					bind:value={email}
				/>
			</label>
			<label>
				recovery code
				<input
					name="recovery_code"
					type="password"
					placeholder="1abDUTxxBeteGs9qcBy2CX"
					autocomplete="off"
					required
				/>
			</label>
			<label>
				new password
				<input
					name="password"
					type="password"
					placeholder="********"
					autocomplete="new-password"
					required
				/>
			</label>
			{#if page.form?.code === 'recovery_code_validation'}
				<p class="notice-validation">{page.form.message}</p>
			{/if}
			<button>recover account</button>
			<a href={resolve('/')}>login</a>
		</form>
	{:else if mode === 'invite_token' || mode === 'invite_token_validation'}
		<h1>register (invited)</h1>
		<form
			method="POST"
			action="?/register_invite&invite_token={account?.invite_token ?? ''}"
			use:enhance
		>
			<label>
				invite token
				<input
					name="invite_token"
					type="text"
					required
					readonly
					value={account?.invite_token ?? ''}
				/>
			</label>
			<label>
				email
				<input name="email" type="email" required readonly value={account?.email ?? ''} />
			</label>
			<label>
				password
				<input
					name="password"
					type="password"
					placeholder="********"
					autocomplete="new-password"
					required
				/>
			</label>
			{#if page.form?.code === 'invite_token_validation'}
				<p class="notice-validation">{page.form.message}</p>
			{:else if account?.code === 'invite_token_validation'}
				<p class="notice-validation">{account.message}</p>
			{/if}
			<button>register</button>
			<a href={resolve('/')}>login</a>
		</form>
	{/if}
</main>

<style>
	main {
		margin: 0 var(--side-padding);
	}
	form {
		display: grid;
		gap: 1em;
		max-width: 500px;
	}
	label {
		display: grid;
		gap: 0.5em;
	}
	button {
		padding: 0.5em;
	}

	p.notice-validation {
		border: 2px solid var(--orange);
		width: max-content;
		padding: 0.25rem 0.5rem;
		background: var(--orange);
	}
</style>
