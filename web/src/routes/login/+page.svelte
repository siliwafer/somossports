<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { dev } from '$app/env';
	import { api, errorText } from '#lib/client/api.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';

	let email = $state('');
	let password = $state('');
	let error = $state('');
	let busy = $state(false);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			await api.post('/auth/login', { email, password });
			await goto(page.url.searchParams.get('next') ?? '/', { refreshAll: true });
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}

	function demo(who: string) {
		email = `${who}@demo.teamledger.app`;
		password = 'teamledger-demo';
	}
</script>

<svelte:head><title>Sign in · TeamLedger</title></svelte:head>

<AuthFrame title="Welcome back" subtitle="Every kid, every team, every game, all in one place.">
	<form class="stack" onsubmit={submit}>
		{#if error}<div class="error-box">{error}</div>{/if}
		<label class="field">Email <input type="email" bind:value={email} autocomplete="email" required /></label>
		<label class="field">Password <input type="password" bind:value={password} autocomplete="current-password" required /></label>
		<a class="small" href="/forgot" style="align-self:flex-end; margin-top:-6px">Forgot password?</a>
		<button class="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
		<p class="small muted">New here? <a href="/signup{page.url.search}">Create a family account</a></p>
	</form>
	{#if dev}
	<div class="demo">
		<p class="section-title">Try a demo account</p>
		<div class="row wrap">
			<button class="small" type="button" onclick={() => demo('ana')}>Ana (parent)</button>
			<button class="small" type="button" onclick={() => demo('marco')}>Marco (parent)</button>
			<button class="small" type="button" onclick={() => demo('leo')}>Leo (14, player)</button>
			<button class="small" type="button" onclick={() => demo('coach.dana')}>Coach Dana</button>
			<button class="small" type="button" onclick={() => demo('director')}>Club director</button>
		</div>
		<p class="small muted"><a href="/dev">Test inbox, push log and data reset</a> (development only)</p>
	</div>
	{/if}
</AuthFrame>

<style>
	.demo { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; }
</style>
