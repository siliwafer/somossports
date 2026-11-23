<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { SPORTS } from '#lib/sports.ts';
	import type { MyRoles, SubAvailability } from '#lib/types.ts';

	/**
	 * Me → Subbing: whether teams that are short can ask you (or your teen) to play, and for what.
	 * Changes save as you make them. League sign-ups live in Find a team, next to the leagues.
	 */
	let { roles, players }: { roles: MyRoles; players: { id: string; firstName: string; age: number }[] } = $props();

	let avail = $state<SubAvailability | null>(null);
	/** What the server has, to know when there's something new to save. */
	let stored = $state('');
	let birthdate = $state('');
	let error = $state('');
	let status = $state<'idle' | 'saving' | 'saved'>('idle');

	// Teens and adults can sub; younger kids play on their own teams only.
	const who = $derived(players.filter((p) => p.age >= 13 || p.id === roles.selfPlayerId));
	const canSub = $derived(!!roles.selfPlayerId || who.length > 0);
	const needsSport = $derived(!!avail?.available && !avail.sports.length);

	async function load() {
		try {
			const a = await api.get<SubAvailability>('/me/sub-availability');
			// A parent with one teen has no one to pick: it's that teen.
			if (!a.playerId || !who.some((p) => p.id === a.playerId)) a.playerId = roles.selfPlayerId ?? who[0]?.id ?? null;
			avail = a;
			stored = JSON.stringify(a);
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

	// Save a moment after the last change, once there's something valid to save.
	$effect(() => {
		const now = JSON.stringify(avail);
		if (!avail || now === stored || needsSport) return;
		const timer = setTimeout(async () => {
			status = 'saving';
			try {
				const saved = await api.put<SubAvailability>('/me/sub-availability', JSON.parse(now));
				stored = JSON.stringify(saved);
				if (JSON.stringify(avail) === now) avail = saved;
				status = 'saved';
				error = '';
			} catch (err) {
				status = 'idle';
				error = errorText(err);
			}
		}, 600);
		return () => clearTimeout(timer);
	});

	const toggleSport = (id: string) => (avail!.sports = avail!.sports.includes(id) ? avail!.sports.filter((s) => s !== id) : [...avail!.sports, id].sort());
	const statusText = $derived(
		needsSport
			? tr("Pick at least one sport below.")
			: status === 'saving'
				? tr("Saving…")
				: status === 'saved'
					? avail?.available
						? tr("Saved. Coaches can find you.")
						: tr("Saved. Coaches won't see you.")
					: avail?.available
						? tr("Coaches can find you.")
						: tr("Off")
	);
	onMount(load);
</script>

<section class="stack" id="subbing">
	<h2>{tr("Subbing")}</h2>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if !canSub}
		<form class="card pad stack" onsubmit={addSelf}>
			<p><span class="bold">{tr("Do you play?")}</span> {tr("Add yourself as a player so teams that are short can ask you to sub, and leagues can put you on a team.")}</p>
			<div class="row wrap"><label class="field" style="max-width:220px">{tr("Your birthday")} <input type="date" bind:value={birthdate} required /></label><button class="primary" style="align-self:flex-end">{tr("Add me as a player")}</button></div>
		</form>
	{:else if avail}
		<div class="card pad stack">
			<label class="row switch">
				<span class="grow"><span class="bold">{tr("Available to sub")}</span><br /><span class="small" class:warn={needsSport} class:muted={!needsSport}>{statusText}</span></span>
				<input type="checkbox" role="switch" bind:checked={avail.available} style="width:auto" />
			</label>
			{#if who.length === 1 && who[0].id !== roles.selfPlayerId}<p class="small bold">{tr("{0} would play.", [who[0].firstName])}</p>{/if}
			<p class="small muted">{tr("Coaches near you who are short a player can find you and ask. You choose whether to go.")}</p>
			{#if avail.available}
				{#if who.length > 1}
					<label class="field" style="max-width:260px">{tr("Who would play")}
						<select bind:value={avail.playerId}>{#each who as p (p.id)}<option value={p.id}>{p.firstName}</option>{/each}</select>
					</label>
				{/if}
				<span class="small bold">{tr("Sports")}</span>
				<div class="row wrap chips">
					{#each SPORTS.filter((s) => !s.solo) as s (s.id)}
						<button type="button" class="chip" class:on={avail.sports.includes(s.id)} aria-pressed={avail.sports.includes(s.id)} onclick={() => toggleSport(s.id)}>{s.emoji} {tr(s.label)}</button>
					{/each}
				</div>
				<div class="grid-2">
					<label class="field">{tr("Positions")} <input bind:value={avail.positions} placeholder={tr("Goalkeeper, defense")} /></label>
					<label class="field">{tr("Town")} <input bind:value={avail.city} placeholder={tr("San Mateo")} /></label>
				</div>
			{/if}
		</div>
	{/if}
</section>

<style>
	.chips { gap: 6px; }
	.chip { padding: 4px 10px; border-radius: 999px; font-size: .85rem; min-height: 0; }
	.chip.on { background: var(--brand); color: var(--brand-ink); border-color: var(--brand); }
	.switch { gap: 12px; align-items: center; }
	.warn { color: var(--warn, #a3530a); }
</style>
