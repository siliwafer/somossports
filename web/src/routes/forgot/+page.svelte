<script lang="ts">
	import { api, errorText } from '#lib/client/api.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';

	let email = $state('');
	let sent = $state(false);
	let error = $state('');
	let busy = $state(false);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			await api.post('/auth/forgot', { email });
			sent = true;
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>Reset password · TeamLedger</title></svelte:head>

<AuthFrame title="Reset your password" subtitle={sent ? '' : "Enter your email and we'll send you a link."}>
	{#if sent}
		<div class="stack">
			<p>If there's an account for <strong>{email}</strong>, a reset link is on its way. It works for one hour.</p>
			<p class="small muted">Nothing arrived? Check spam, or <button class="link" onclick={() => (sent = false)}>try again</button>.</p>
			<a href="/login">Back to sign in</a>
		</div>
	{:else}
		<form class="stack" onsubmit={submit}>
			{#if error}<div class="error-box">{error}</div>{/if}
			<label class="field">Email <input type="email" bind:value={email} autocomplete="email" required /></label>
			<button class="primary" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
			<a class="small" href="/login">Back to sign in</a>
		</form>
	{/if}
</AuthFrame>

<style>
	.link { background: none; border: 0; padding: 0; color: var(--brand); text-decoration: underline; cursor: pointer; font: inherit; }
</style>
