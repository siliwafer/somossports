<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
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

<svelte:head><title>{tr("Parental consent · Somos Sports")}</title></svelte:head>

<AuthFrame title={done ? tr("Login created") : tr("Parental consent")}>
	<div class="stack">
		{#if error}<div class="error-box">{error}</div>{/if}
		{#if done && info}
			<p>{tr("{0} can now sign in with", [info.childName])} <strong>{info.childEmail}</strong>.</p>
			<p class="small muted">{tr("We've emailed you a confirmation with a link to revoke consent at any time. You can also remove the login from the Family page.")}</p>
			<a class="btn btn-primary" style="align-self:flex-start" href="/family">{tr("Go to Family")}</a>
		{:else if info}
			<p>{tr("{0}, you asked to create a restricted login for", [info.guardianName])} <strong>{info.childName}</strong>{tr(", who is under 13.")}</p>
			<ul class="small notice">
				<li>{tr("We collect only the email")} <strong>{info.childEmail}</strong> {tr("and a password from {0}, so they can sign in.", [info.childName])}</li>
				<li>{tr("{0} can see the family schedule and their teams. They cannot send or receive messages or RSVP.", [info.childName])}</li>
				<li>{tr("We don't show {0}'s information outside their teams, and never sell it or use it for advertising.", [info.childName])}</li>
				<li>{tr("You can review or delete {0}'s information, or revoke consent, at any time.", [info.childName])}</li>
			</ul>
			<p class="small">{tr("Read the")} <a href="/privacy#children" target="_blank">{tr("children's privacy notice")}</a>.</p>
			<button class="primary" disabled={busy} onclick={confirm}>{busy ? tr("Creating…") : `I'm ${info.childName}'s parent or guardian, and I consent`}</button>
			<p class="small faint">{tr("Didn't ask for this? Close this page and nothing will be created.")}</p>
		{:else if !error}
			<p class="muted">{tr("Loading…")}</p>
		{/if}
	</div>
</AuthFrame>

<style>
	.notice { margin: 0; padding-left: 18px; display: grid; gap: 6px; }
</style>
