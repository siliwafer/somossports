<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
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

<svelte:head><title>{tr("Reset password · Somos Sports")}</title></svelte:head>

<AuthFrame title={tr("Reset your password")} subtitle={sent ? '' : tr("Enter your email and we'll send you a link.")}>
	{#if sent}
		<div class="stack">
			<p>{tr("If there's an account for")} <strong>{email}</strong>{tr(", a reset link is on its way. It works for one hour.")}</p>
			<p class="small muted">{tr("Nothing arrived? Check spam, or")} <button class="link" onclick={() => (sent = false)}>{tr("try again")}</button>.</p>
			<a href="/login">{tr("Back to sign in")}</a>
		</div>
	{:else}
		<form class="stack" onsubmit={submit}>
			{#if error}<div class="error-box">{error}</div>{/if}
			<label class="field">{tr("Email")} <input type="email" bind:value={email} autocomplete="email" required /></label>
			<button class="primary" disabled={busy}>{busy ? tr("Sending…") : tr("Send reset link")}</button>
			<a class="small" href="/login">{tr("Back to sign in")}</a>
		</form>
	{/if}
</AuthFrame>

<style>
	.link { background: none; border: 0; padding: 0; color: var(--brand); text-decoration: underline; cursor: pointer; font: inherit; }
</style>
