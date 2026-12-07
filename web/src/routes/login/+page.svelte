<script lang="ts">
	import Seo from '#lib/components/Seo.svelte';
	import { tr } from '#lib/i18n/index.svelte.ts';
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
		email = `${who}@demo.somossports.com`;
		password = 'somossports-demo';
	}
</script>

<Seo title={tr("Sign in · Somos Sports")} description={tr("Sign in to Somos Sports for your family's schedule, team chat, live scores, leagues and tickets.")} />

<AuthFrame title={tr("Welcome back")} subtitle={tr("Every player, every team, every game, all in one place.")}>
	<form class="stack" onsubmit={submit}>
		{#if error}<div class="error-box">{error}</div>{/if}
		<label class="field">{tr("Email")} <input type="email" bind:value={email} autocomplete="email" required /></label>
		<label class="field">{tr("Password")} <input type="password" bind:value={password} autocomplete="current-password" required /></label>
		<a class="small" href="/forgot" style="align-self:flex-end; margin-top:-6px">{tr("Forgot password?")}</a>
		<button class="primary" disabled={busy}>{busy ? tr("Signing in…") : tr("Sign in")}</button>
		{#if page.data.signupsOpen}<p class="small muted">{tr("New here?")} <a href="/signup{page.url.search}">{tr("Create an account")}</a></p>
		{:else}<p class="small muted">{tr("New accounts open soon.")}</p>{/if}
	</form>
	{#if dev}
	<div class="demo">
		<p class="section-title">{tr("Try a demo account")}</p>
		<div class="row wrap">
			<button class="small" type="button" onclick={() => demo('ana')}>{tr("Ana (parent)")}</button>
			<button class="small" type="button" onclick={() => demo('marco')}>{tr("Marco (parent)")}</button>
			<button class="small" type="button" onclick={() => demo('leo')}>{tr("Leo (14, player)")}</button>
			<button class="small" type="button" onclick={() => demo('coach.dana')}>{tr("Coach Dana")}</button>
			<button class="small" type="button" onclick={() => demo('director')}>{tr("Club director")}</button>
		</div>
		<p class="small muted"><a href="/dev">{tr("Test inbox, push log and data reset")}</a> {tr("(development only)")}</p>
	</div>
	{/if}
</AuthFrame>

<style>
	.demo { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; }
</style>
