<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { api } from '#lib/client/api.ts';
	import TripCard from './TripCard.svelte';
	import TripEditor from './TripEditor.svelte';
	import Icon from './Icon.svelte';
	import type { TeamEvent, Trip, TripPerson } from '#lib/types.ts';

	let { teamId, staff, events, mine = [] }: { teamId: string; staff: boolean; events: TeamEvent[]; mine?: string[] } = $props();
	let trips = $state<Trip[]>([]);
	let roster = $state<TripPerson[]>([]);
	let editing = $state<Trip | 'new' | null>(null);
	let open = $state<string | null>(null);

	async function load() {
		trips = await api.get<Trip[]>(`/teams/${teamId}/trips`);
		if (staff && !roster.length) {
			const t = await api.get<{ roster: { playerId: string; firstName: string; lastName: string }[] }>(`/teams/${teamId}`);
			roster = t.roster.map((r) => ({ playerId: r.playerId, name: `${r.firstName} ${r.lastName}` }));
		}
	}
	$effect(() => {
		load();
	});
	const upcoming = $derived(trips.filter((t) => !t.events.length || t.events.some((e) => Date.parse(e.startsAt) > Date.now() - 3 * 86400_000)));
</script>

{#if staff || upcoming.length}
	<section class="card pad stack">
		<div class="row between wrap">
			<h2><Icon name="car" size={20} /> {tr("Travel")}</h2>
			{#if staff && !editing}<button class="small" onclick={() => (editing = 'new')}><Icon name="plus" size={14} /> {tr("Plan a trip")}</button>{/if}
		</div>
		{#if editing}
			<TripEditor {teamId} trip={editing === 'new' ? null : editing} roster={editing === 'new' ? roster : editing.roster} {events}
				onsaved={() => { editing = null; load(); }} oncancel={() => (editing = null)} />
		{:else}
			{#each upcoming as t (t.id)}
				{#if open === t.id}
					<TripCard trip={t} {mine} onedit={() => (editing = t)} />
					<div><button class="small ghost" onclick={() => (open = null)}>{tr("Close")}</button></div>
				{:else}
					<button class="trip-row" onclick={() => (open = t.id)}>
						<span class="bold">{t.title}</span>
						<span class="small muted">{[t.hotel?.name, t.flights.length ? `${t.flights.length} flight${t.flights.length === 1 ? '' : 's'}` : null, t.rooms.length ? `${t.rooms.length} rooms` : null].filter(Boolean).join(' · ') || tr("Details coming")}</span>
					</button>
				{/if}
			{:else}
				<p class="small muted">{tr("Going somewhere overnight? Post the hotel, who’s rooming together, flights and chaperones. Families see it on the event.")}</p>
			{/each}
		{/if}
	</section>
{/if}

<style>
	.trip-row { text-transform: none; letter-spacing: normal; font: inherit; color: var(--text); display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: left; width: 100%; background: var(--surface-2); border: none; border-radius: var(--radius-sm); padding: 10px 12px; }
</style>
