<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { sport } from '#lib/sports.ts';
	import { money } from '#lib/money.ts';
	import type { League } from '#lib/types.ts';

	/** Leagues taking registrations: coaches enter a team; players sign up on their own and get placed. */
	let { players }: { players: { id: string; firstName: string }[] } = $props();

	let leagues = $state<League[]>([]);
	let open = $state<string | null>(null);
	let form = $state({ playerId: '', positions: '', note: '' });
	let done = $state<Record<string, boolean>>({});
	let error = $state('');

	onMount(async () => {
		try {
			leagues = await api.get<League[]>('/leagues');
		} catch (e) {
			error = errorText(e);
		}
	});

	async function signUp(divisionId: string) {
		error = '';
		try {
			await api.post(`/divisions/${divisionId}/free-agents`, { playerId: form.playerId || players[0]?.id, positions: form.positions || null, note: form.note || null });
			done[divisionId] = true;
			open = null;
		} catch (e) {
			error = errorText(e);
		}
	}
	const gender = (g: string) => ({ coed: tr("Coed"), girls: tr("Girls"), boys: tr("Boys"), women: tr("Women"), men: tr("Men"), open: tr("Open") })[g] ?? g;
</script>

{#if leagues.length}
	<section class="stack" id="leagues">
		<h2><Icon name="trophy" size={20} /> {tr("Leagues taking players")}</h2>
		<p class="small muted">{tr("Sign up on your own (or your teen) and the league puts you on a team. Coaches can enter a whole team from their team page.")}</p>
		{#if error}<div class="error-box">{error}</div>{/if}
		{#each leagues as l (l.id)}
			<div class="card">
				<div class="lh"><span class="bold">{sport(l.sport).emoji} {l.name}</span> <span class="small muted">· {l.orgName} · {l.season}</span></div>
				{#each l.divisions as d (d.id)}
					<div class="div row wrap">
						<span class="grow">{d.name} <span class="small muted">{[d.ageGroup, gender(d.gender)].filter(Boolean).join(' · ')}{d.feeCents ? ` · ${money(d.feeCents)} a team` : ''}</span></span>
						{#if done[d.id]}<span class="badge brand">{tr("Signed up")}</span>
						{:else if players.length}<button class="small" onclick={() => (open = open === d.id ? null : d.id)}>{tr("Sign up as a player")}</button>
						{:else}<a class="small" href="/me#playing">{tr("Add yourself as a player to sign up")}</a>{/if}
					</div>
					{#if open === d.id}
						<form class="div stack" onsubmit={(e) => (e.preventDefault(), signUp(d.id))}>
							{#if players.length > 1}<label class="field">{tr("Who")} <select bind:value={form.playerId}>{#each players as p (p.id)}<option value={p.id}>{p.firstName}</option>{/each}</select></label>{/if}
							<div class="grid-2">
								<label class="field">{tr("Positions")} <input bind:value={form.positions} placeholder={tr("Any")} /></label>
								<label class="field">{tr("Anything the league should know")} <input bind:value={form.note} placeholder={tr("Can’t do Sundays")} /></label>
							</div>
							<div class="row"><button class="primary small">{tr("Sign up")}</button><button type="button" class="ghost small" onclick={() => (open = null)}>{tr("Cancel")}</button></div>
						</form>
					{/if}
				{/each}
			</div>
		{/each}
	</section>
{/if}

<style>
	.lh { padding: 12px 16px; background: var(--surface-2); }
	.div { padding: 10px 16px; border-top: 1px solid var(--border); gap: 10px; }
</style>
