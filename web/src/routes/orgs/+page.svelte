<script lang="ts">
	import { tr, trv } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { sport } from '#lib/sports.ts';
	import type { OrgDetail } from '#lib/types.ts';

	let { data } = $props();
	let creating = $state(false);
	let form = $state({ name: '', kind: 'rec_center', city: '' });
	let error = $state('');
	const KIND = { rec_center: 'Rec center', league: 'League', school: 'School', club: 'Club' } as const;

	async function create(e: SubmitEvent) {
		e.preventDefault();
		try {
			const o = await api.post<OrgDetail>('/orgs', form);
			goto(`/orgs/${o.id}`);
		} catch (err) {
			error = errorText(err);
		}
	}
</script>

<svelte:head><title>{tr("Organizations · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:18px; max-width:860px">
	<a href="/me" class="back">{tr("← Me")}</a>
	<div class="page-head">
		<h1>{tr("Organizations")}</h1>
		<button class="small" onclick={() => (creating = !creating)}><Icon name="plus" size={16} /> {tr("New organization")}</button>
	</div>
	<p class="muted">{tr("Rec centers, leagues and schools run seasons here: divisions by age and gender, team registration, brackets or round robins, and refs.")}</p>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if creating}
		<form class="card pad stack" onsubmit={create}>
			<div class="grid-2">
				<label class="field">{tr("Name")} <input bind:value={form.name} required placeholder={tr("San Mateo Parks & Rec")} /></label>
				<label class="field">{tr("Kind")} <select bind:value={form.kind}>{#each Object.entries(KIND) as [k, l]}<option value={k}>{l}</option>{/each}</select></label>
				<label class="field">{tr("Town or city")} <input bind:value={form.city} /></label>
			</div>
			<div class="row"><button class="primary">{tr("Create")}</button></div>
		</form>
	{/if}

	<section class="stack">
		<h2>{tr("Yours")}</h2>
		{#each data.orgs as o (o.id)}
			<a class="card pad row org" href="/orgs/{o.id}">
				<Icon name="club" size={22} />
				<span class="grow"><span class="bold">{o.name}</span><br /><span class="small muted">{tr(KIND[o.kind])}{o.city ? ` · ${o.city}` : ''} · {o.leagueCount === 1 ? tr("1 league") : tr("{0} leagues", [o.leagueCount])}</span></span>
				<span class="small">{o.roles.length ? o.roles.map(trv).join(', ') : tr("Your team plays here")}</span>
			</a>
		{:else}
			<div class="card empty">{tr("You don't run an organization, and none of your teams are in a league yet.")}</div>
		{/each}
	</section>

	{#if data.open.length}
		<section class="stack">
			<h2>{tr("Leagues taking teams")}</h2>
			{#each data.open as l (l.id)}
				<a class="card pad stack org" href="/orgs/{l.orgId}#{l.id}">
					<span class="small muted">{sport(l.sport).emoji} {tr(sport(l.sport).label)} · {l.season} · {l.orgName}</span>
					<span class="bold">{l.name}</span>
					<span class="small">{l.divisions.map((d) => d.name).join(' · ')}</span>
				</a>
			{/each}
		</section>
	{/if}
</div>

<style>
	.org { color: var(--text); gap: 12px; }
	.org:hover { text-decoration: none; }
</style>
