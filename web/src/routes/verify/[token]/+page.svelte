<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';

	let status = $state<'checking' | 'done' | 'failed'>('checking');
	let message = $state('');

	// Once only: the token is single-use.
	onMount(() => {
		api
			.post<{ email: string }>('/auth/verify', { token: page.params.token })
			.then((r) => {
				status = 'done';
				message = r.email;
				invalidateAll();
			})
			.catch((err) => {
				status = 'failed';
				message = errorText(err);
			});
	});
</script>

<svelte:head><title>{tr("Confirm email · Somos Sports")}</title></svelte:head>

<AuthFrame title={status === 'done' ? tr("Email confirmed") : status === 'failed' ? tr("That didn't work") : tr("Confirming…")}>
	<div class="stack">
		{#if status === 'done'}
			<p><strong>{message}</strong> {tr("is confirmed. Thanks!")}</p>
			<a class="btn btn-primary" style="align-self:flex-start" href="/">{tr("Go to Somos Sports")}</a>
		{:else if status === 'failed'}
			<p>{message}</p>
			<p class="small muted">{tr("Sign in and use “Resend confirmation email” in Settings to get a new link.")}</p>
			<a href="/settings">{tr("Settings")}</a>
		{/if}
	</div>
</AuthFrame>
