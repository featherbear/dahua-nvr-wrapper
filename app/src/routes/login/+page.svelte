<script lang="ts">
	import { enhance } from '$app/forms';
	let { form } = $props();
	let busy = $state(false);
</script>

<svelte:head><title>Sign in, Cameras</title></svelte:head>

<main>
	<form
		method="POST"
		use:enhance={() => {
			busy = true;
			return async ({ update }) => {
				await update();
				busy = false;
			};
		}}
	>
		<h1>Cameras</h1>
		<label>
			<span>Username</span>
			<input name="username" autocomplete="username" autocapitalize="none" required value={form?.username ?? ''} />
		</label>
		<label>
			<span>Password</span>
			<input name="password" type="password" autocomplete="current-password" required />
		</label>
		{#if form?.error}<p class="err" role="alert">{form.error}</p>{/if}
		<button class="btn" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
	</form>
</main>

<style>
	main {
		min-height: 100dvh;
		display: grid;
		place-items: center;
		padding: 20px;
		background: var(--g0);
	}
	form {
		width: min(340px, 100%);
		display: grid;
		gap: 14px;
	}
	h1 {
		font-size: 22px;
		font-weight: 700;
		margin-bottom: 6px;
	}
	label {
		display: grid;
		gap: 6px;
		font-size: 13px;
		color: var(--g7);
	}
	input {
		background: var(--g2);
		border: 0;
		border-radius: var(--radius);
		padding: 11px 12px;
		font-size: 16px;
		box-shadow: inset 0 0 0 1px var(--g3);
	}
	input:focus-visible {
		outline: 2px solid var(--r1);
		outline-offset: 0;
	}
	.btn {
		padding: 12px;
		margin-top: 4px;
	}
	p {
		font-size: 13px;
	}
</style>
