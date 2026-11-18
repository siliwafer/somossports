<script lang="ts">
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';

	const token = page.params.token!;
	let info = $state<{ childName: string; childEmail: string; guardianName: string } | null>(null);
	let error = $state('');
	let done = $state(false);
	let busy = $state(false);

	onMount(() => {
		api
			.get<{ childName: string; childEmail: string; guardianName: string }>(`/consent/${encodeURIComponent(token)}`)
			.then((r) => (info = r))
			.catch((err) => (error = errorText(err)));
	});

	async function confirm() {
		busy = true;
		error = '';
		try {
			await api.post('/consent/confirm', { token });
			done = true;
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>Parental consent · TeamLedger</title></svelte:head>

<AuthFrame title={done ? 'Login created' : 'Parental consent'}>
	<div class="stack">
		{#if error}<div class="error-box">{error}</div>{/if}
		{#if done && info}
			<p>{info.childName} can now sign in with <strong>{info.childEmail}</strong>.</p>
			<p class="small muted">We've emailed you a confirmation with a link to revoke consent at any time. You can also remove the login from the Family page.</p>
			<a class="btn btn-primary" style="align-self:flex-start" href="/family">Go to Family</a>
		{:else if info}
			<p>{info.guardianName}, you asked to create a restricted login for <strong>{info.childName}</strong>, who is under 13.</p>
			<ul class="small notice">
				<li>We collect only the email <strong>{info.childEmail}</strong> and a password from {info.childName}, so they can sign in.</li>
				<li>{info.childName} can see the family schedule and their teams. They cannot send or receive messages or RSVP.</li>
				<li>We don't show {info.childName}'s information outside their teams, and never sell it or use it for advertising.</li>
				<li>You can review or delete {info.childName}'s information, or revoke consent, at any time.</li>
			</ul>
			<p class="small">Read the <a href="/privacy#children" target="_blank">children's privacy notice</a>.</p>
			<button class="primary" disabled={busy} onclick={confirm}>{busy ? 'Creating…' : `I'm ${info.childName}'s parent or guardian, and I consent`}</button>
			<p class="small faint">Didn't ask for this? Close this page and nothing will be created.</p>
		{:else if !error}
			<p class="muted">Loading…</p>
		{/if}
	</div>
</AuthFrame>

<style>
	.notice { margin: 0; padding-left: 18px; display: grid; gap: 6px; }
</style>
