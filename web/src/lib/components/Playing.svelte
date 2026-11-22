<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { SPORTS, sport } from '#lib/sports.ts';
	import type { FreeAgent, MyRoles, SubAvailability } from '#lib/types.ts';

	/** Me → Playing: your own player profile, subbing for other teams, and league sign-ups. */
	let { roles, players }: { roles: MyRoles; players: { id: string; firstName: string; age: number }[] } = $props();

	let avail = $state<SubAvailability | null>(null);
	let signups = $state<FreeAgent[]>([]);
	let birthdate = $state('');
	let error = $state('');
	let saved = $state(false);

	// Teens and adults can sub; younger kids play on their own teams only.
	const who = $derived(players.filter((p) => p.age >= 13 || p.id === roles.selfPlayerId));

	async function load() {
		try {
			[avail, signups] = await Promise.all([api.get<SubAvailability>('/me/sub-availability'), api.get<FreeAgent[]>('/me/free-agents')]);
		} catch (e) {
			error = errorText(e);
		}
	}
	async function addSelf(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			await api.post('/me/player', { birthdate });
			await invalidateAll();
			await load();
		} catch (err) {
			error = errorText(err);
		}
	}
	async function saveAvail() {
		error = '';
		saved = false;
		try {
			avail = await api.put<SubAvailability>('/me/sub-availability', avail);
			saved = true;
		} catch (err) {
			error = errorText(err);
		}
	}
	const toggleSport = (id: string) => (avail!.sports = avail!.sports.includes(id) ? avail!.sports.filter((s) => s !== id) : [...avail!.sports, id]);
	async function withdraw(f: FreeAgent) {
		await api.del(`/free-agents/${f.id}`);
		await load();
	}
	onMount(load);
</script>

<section class="stack" id="playing">
	<h2>{tr("Playing")}</h2>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if !roles.selfPlayerId && !who.length}
		<form class="card pad stack" onsubmit={addSelf}>
			<p><span class="bold">{tr("Do you play?")}</span> {tr("Add yourself as a player so leagues can put you on a team and teams can ask you to sub.")}</p>
			<div class="row wrap"><label class="field" style="max-width:220px">{tr("Your birthday")} <input type="date" bind:value={birthdate} required /></label><button class="primary" style="align-self:flex-end">{tr("Add me as a player")}</button></div>
		</form>
	{/if}

	{#if avail && (roles.selfPlayerId || who.length)}
		<div class="card pad stack">
			<label class="row bold"><input type="checkbox" bind:checked={avail.available} style="width:auto" /> {tr("Available to sub for other teams")}</label>
			{#if avail.available}
				{#if who.length > 1}
					<label class="field" style="max-width:260px">{tr("Who would play")}
						<select bind:value={avail.playerId}>{#each who as p (p.id)}<option value={p.id}>{p.firstName}</option>{/each}</select>
					</label>
				{/if}
				<div class="row wrap chips">
					{#each SPORTS.filter((s) => !s.solo) as s (s.id)}
						<button type="button" class="chip" class:on={avail.sports.includes(s.id)} onclick={() => toggleSport(s.id)}>{s.emoji} {tr(s.label)}</button>
					{/each}
				</div>
				<div class="grid-2">
					<label class="field">{tr("Positions")} <input bind:value={avail.positions} placeholder={tr("Goalkeeper, defense")} /></label>
					<label class="field">{tr("Town")} <input bind:value={avail.city} placeholder={tr("San Mateo")} /></label>
				</div>
			{/if}
			<div class="row"><button class="primary small" onclick={saveAvail}>{tr("Save")}</button>{#if saved}<span class="small muted">{tr("Saved. Coaches who need a sub can find you.")}</span>{/if}</div>
		</div>
	{/if}

	<div class="card">
		{#each signups as f (f.id)}
			<div class="line row wrap">
				<span class="grow"><span class="bold">{f.leagueName}</span> · {f.divisionName}<br /><span class="small muted">{f.orgName} · {f.playerName}</span></span>
				{#if f.status === 'placed'}<span class="badge brand">{tr("On {0}", [f.teamName])}</span>{:else}<span class="badge accent">{tr("Waiting for a team")}</span><button class="small ghost" onclick={() => withdraw(f)}>{tr("Withdraw")}</button>{/if}
			</div>
		{/each}
		<a class="line row" href="/discover#leagues"><Icon name="search" size={18} /><span class="grow">{tr("Find a league to join on your own")}</span><span class="faint">›</span></a>
	</div>
</section>

<style>
	.chips { gap: 6px; }
	.chip { padding: 4px 10px; border-radius: 999px; font-size: .85rem; min-height: 0; }
	.chip.on { background: var(--brand); color: var(--brand-ink); border-color: var(--brand); }
	.line { padding: 12px 16px; border-bottom: 1px solid var(--border); gap: 12px; color: var(--text); }
	.line:last-child { border-bottom: none; }
	a.line:hover { text-decoration: none; background: var(--surface-2); }
</style>
