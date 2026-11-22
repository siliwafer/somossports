<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { invalidateAll } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { money, toCents } from '#lib/money.ts';
	import type { Division, FreeAgent } from '#lib/types.ts';

	/** Organizer tools on a division: fee, age window, standings, and placing free agents. */
	let { d, manage, admin }: { d: Division; manage: boolean; admin: boolean } = $props();

	let fee = $state('');
	let after = $state('');
	let before = $state('');
	let agents = $state<FreeAgent[] | null>(null);
	let placeOn = $state<Record<string, string>>({});
	let error = $state('');
	let editing = $state(false);
	$effect(() => {
		fee = d.feeCents ? String(d.feeCents / 100) : '';
		after = d.bornAfter ?? '';
		before = d.bornBefore ?? '';
	});

	async function run(fn: () => Promise<unknown>) {
		error = '';
		try {
			await fn();
			await invalidateAll();
		} catch (e) {
			error = errorText(e);
		}
	}
	const saveRules = () =>
		run(async () => {
			if (admin) await api.put(`/divisions/${d.id}/fee`, { feeCents: fee ? toCents(fee) : null });
			await api.put(`/divisions/${d.id}/eligibility`, { bornAfter: after || null, bornBefore: before || null });
			editing = false;
		});
	async function loadAgents() {
		agents = await api.get<FreeAgent[]>(`/divisions/${d.id}/free-agents`);
	}
	const place = (f: FreeAgent) =>
		run(async () => {
			agents = await api.post<FreeAgent[]>(`/free-agents/${f.id}`, { teamId: placeOn[f.id] });
		});
	const accepted = $derived(d.teams.filter((t) => t.status === 'accepted'));
</script>

{#if error}<div class="error-box">{error}</div>{/if}

<div class="row wrap rules">
	<span class="small muted">
		{d.feeCents ? `${money(d.feeCents)} a team` : tr("No fee")}
		· {d.bornAfter || d.bornBefore ? `Born ${d.bornAfter ? `on or after ${d.bornAfter}` : ''}${d.bornAfter && d.bornBefore ? ' and ' : ''}${d.bornBefore ? `on or before ${d.bornBefore}` : ''}` : tr("Any age")}
	</span>
	{#if manage}<button class="small ghost" onclick={() => (editing = !editing)}>{tr("Fee and ages")}</button>{/if}
	{#if d.teams.some((t) => t.ineligible)}<span class="badge accent">{(d.teams.filter((t) => t.ineligible).length === 1 ? tr("1 team has players outside the age range") : tr("{0} teams have players outside the age range", [d.teams.filter((t) => t.ineligible).length]))}</span>{/if}
</div>
{#if editing}
	<form class="row wrap rules" onsubmit={(e) => (e.preventDefault(), saveRules())}>
		{#if admin}<label class="field">{tr("Fee per team ($)")} <input bind:value={fee} inputmode="decimal" placeholder={tr("Free")} style="max-width:120px" /></label>{/if}
		<label class="field">{tr("Born on or after")} <input type="date" bind:value={after} /></label>
		<label class="field">{tr("Born on or before")} <input type="date" bind:value={before} /></label>
		<button class="small primary" style="align-self:flex-end">{tr("Save")}</button>
	</form>
	<p class="small muted">{tr("Teams owe the fee when you accept them; coaches pay from the app. Teams with players outside the birthdate window can’t enter.")}</p>
{/if}

{#if d.teams.some((t) => t.fee)}
	<div class="row wrap">
		{#each d.teams.filter((t) => t.fee) as t (t.teamId)}
			<span class="badge {t.fee === 'paid' ? 'brand' : t.fee === 'due' ? 'accent' : ''}">{t.name.split(' ').slice(0, 3).join(' ')}: {t.fee === 'paid' ? 'paid' : t.fee === 'due' ? tr("fee due") : 'waived'}</span>
		{/each}
	</div>
{/if}

{#if d.standings.length && d.standings.some((s) => s.played)}
	<div class="tablewrap">
		<table>
			<thead><tr><th>{tr("Team")}</th><th>{tr("GP")}</th><th>W</th><th>L</th><th>T</th><th>+/-</th><th>{tr("Pts")}</th></tr></thead>
			<tbody>
				{#each d.standings as s, i (s.teamId)}
					<tr><td>{i + 1}. {s.teamName}</td><td>{s.played}</td><td>{s.w}</td><td>{s.l}</td><td>{s.t}</td><td>{s.diff > 0 ? '+' : ''}{s.diff}</td><td class="bold">{s.pts}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

{#if manage && d.freeAgents}
	{#if !agents}
		<button class="small" onclick={loadAgents}>{(d.freeAgents === 1 ? tr("1 player looking for a team") : tr("{0} players looking for a team", [d.freeAgents]))}</button>
	{:else}
		<div class="stack agents">
			{#each agents as f (f.id)}
				<div class="row wrap">
					<span class="grow"><span class="bold">{f.playerName}</span> <span class="small muted">· {f.age} · {f.positions ?? tr("Any position")}{f.note ? ` · “${f.note}”` : ''}</span></span>
					{#if f.status === 'placed'}<span class="badge brand">{tr("On {0}", [f.teamName])}</span>
					{:else if accepted.length}
						<select bind:value={placeOn[f.id]} style="width:auto" aria-label={tr("Team for {0}", [f.playerName])}><option value="">{tr("Choose a team")}</option>{#each accepted as t (t.teamId)}<option value={t.teamId}>{t.name}</option>{/each}</select>
						<button class="small primary" disabled={!placeOn[f.id]} onclick={() => place(f)}>{tr("Place")}</button>
					{:else}<span class="small muted">{tr("Accept a team first")}</span>{/if}
				</div>
			{/each}
		</div>
	{/if}
{/if}

<style>
	.rules { gap: 10px; align-items: center; }
	.tablewrap { overflow-x: auto; }
	table { border-collapse: collapse; width: 100%; max-width: 560px; }
	th, td { padding: 6px 8px; border-bottom: 1px solid var(--border); text-align: center; font-variant-numeric: tabular-nums; }
	th:first-child, td:first-child { text-align: left; }
	thead th { font-family: var(--display); text-transform: uppercase; font-size: .75rem; letter-spacing: .05em; }
	.agents { padding: 10px; background: var(--surface-2); border-radius: var(--radius-sm); gap: 8px; }
</style>
