<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import AuthFrame from '#lib/components/AuthFrame.svelte';

	let error = $state('');
	let done = $state<string | null>(null);
	let busy = $state(false);

	async function revoke() {
		busy = true;
		error = '';
		try {
			done = (await api.post<{ childName: string }>('/consent/revoke', { token: page.params.token })).childName;
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{tr("Revoke consent · Somos Sports")}</title></svelte:head>

<AuthFrame title={done ? tr("Consent revoked") : tr("Revoke parental consent")}>
	<div class="stack">
		{#if error}<div class="error-box">{error}</div>{/if}
		{#if done}
			<p>{tr("{0}'s login is deleted and we've stopped collecting information from them. Their profile stays on your Family page, managed by you.", [done])}</p>
			<a href="/family">{tr("Go to Family")}</a>
		{:else}
			<p>{tr("This deletes your child's Somos Sports login straight away. Their profile, teams and schedule stay, managed by you.")}</p>
			<button class="danger" disabled={busy} onclick={revoke}>{busy ? tr("Revoking…") : tr("Revoke consent and delete the login")}</button>
		{/if}
	</div>
</AuthFrame>
