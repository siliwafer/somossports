<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import FormEditor from '#lib/components/FormEditor.svelte';
	import type { Form, FormField } from '#lib/types.ts';

	// /forms/new?team=…|league=…&kind=waiver|medical|custom
	const teamId = page.url.searchParams.get('team') ?? undefined;
	const leagueId = page.url.searchParams.get('league') ?? undefined;
	const kind = (['waiver', 'medical', 'custom'] as const).find((k) => k === page.url.searchParams.get('kind')) ?? 'custom';
	let start = $state<{ title: string; body: string; fields: FormField[] } | null>(null);
	let error = $state('');

	onMount(async () => {
		try {
			start = await api.get<{ kind: Form['kind']; title: string; body: string; fields: FormField[] }>(`/forms/templates/${kind}`);
		} catch (e) {
			error = errorText(e);
		}
	});
</script>

<svelte:head><title>{tr("New form · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:16px; max-width:1100px">
	<a href={teamId ? `/teams/${teamId}` : '/today'} class="back" onclick={(e) => { if (history.length > 1) { e.preventDefault(); history.back(); } }}>{tr("← Back")}</a>
	<h1>{kind === 'waiver' ? tr("New waiver") : kind === 'medical' ? tr("New medical form") : tr("New form")}</h1>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if !teamId && !leagueId}<div class="error-box">{tr("Open this from a team or a league.")}</div>
	{:else if start}<FormEditor scope={{ teamId, leagueId, kind }} {start} />{/if}
</div>
