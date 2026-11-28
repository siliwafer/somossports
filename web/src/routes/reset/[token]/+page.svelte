<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';

	const token = page.params.token!;
	let valid = $state<boolean | null>(null);
	let password = $state('');
	let confirm = $state('');
	let done = $state(false);
	let error = $state('');
	let busy = $state(false);

	onMount(() => {
		api.get<{ valid: boolean }>(`/auth/reset?token=${encodeURIComponent(token)}`).then((r) => (valid = r.valid)).catch(() => (valid = false));
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (password !== confirm) {
			error = tr("The passwords don't match");
			return;
		}
		busy = true;
		error = '';
		try {
			await api.post('/auth/reset', { token, password });
			done = true;
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{tr("Choose a new password · Somos Sports")}</title></svelte:head>

<AuthFrame title={tr("Choose a new password")}>
	{#if done}
		<div class="stack">
			<p>{tr("Your password is changed, and every device was signed out.")}</p>
			<a class="btn btn-primary" style="align-self:flex-start" href="/login">{tr("Sign in")}</a>
		</div>
	{:else if valid === false}
		<div class="stack">
			<p>{tr("This reset link has expired or was already used.")}</p>
			<a href="/forgot">{tr("Send a new link")}</a>
		</div>
	{:else if valid}
		<form class="stack" onsubmit={submit}>
			{#if error}<div class="error-box">{error}</div>{/if}
			<label class="field">{tr("New password")} <input type="password" bind:value={password} minlength="8" maxlength="200" autocomplete="new-password" required /></label>
			<label class="field">{tr("Confirm it")} <input type="password" bind:value={confirm} minlength="8" maxlength="200" autocomplete="new-password" required /></label>
			<button class="primary" disabled={busy}>{busy ? tr("Saving…") : tr("Save password")}</button>
		</form>
	{:else}
		<p class="muted">{tr("Checking your link…")}</p>
	{/if}
</AuthFrame>
