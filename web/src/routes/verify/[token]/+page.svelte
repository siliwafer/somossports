<script lang="ts">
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

<svelte:head><title>Confirm email · TeamLedger</title></svelte:head>

<AuthFrame title={status === 'done' ? 'Email confirmed' : status === 'failed' ? "That didn't work" : 'Confirming…'}>
	<div class="stack">
		{#if status === 'done'}
			<p><strong>{message}</strong> is confirmed. Thanks!</p>
			<a class="btn btn-primary" style="align-self:flex-start" href="/">Go to TeamLedger</a>
		{:else if status === 'failed'}
			<p>{message}</p>
			<p class="small muted">Sign in and use “Resend confirmation email” in Settings to get a new link.</p>
			<a href="/settings">Settings</a>
		{/if}
	</div>
</AuthFrame>
