<script lang="ts">
	import { untrack } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { fromLocalInput, shortDate, toLocalInput } from '#lib/format.ts';
	import type { TeamEvent, Trip, TripPerson } from '#lib/types.ts';

	let {
		teamId,
		trip = null,
		roster,
		events,
		eventId = null,
		onsaved,
		oncancel
	}: { teamId: string; trip?: Trip | null; roster: TripPerson[]; events: TeamEvent[]; eventId?: string | null; onsaved: (t: Trip | null) => void; oncancel: () => void } = $props();

	const key = () => Math.random().toString(36).slice(2, 10);
	let f = $state(untrack(() => ({
		title: trip?.title ?? '',
		notes: trip?.notes ?? '',
		hotel: { name: trip?.hotel?.name ?? '', address: trip?.hotel?.address ?? '', phone: trip?.hotel?.phone ?? '', checkIn: toLocalInput(trip?.hotel?.checkIn ?? null), checkOut: toLocalInput(trip?.hotel?.checkOut ?? null) },
		rooms: (trip?.rooms ?? []).map((r) => ({ id: r.id, name: r.name, chaperone: r.chaperone ?? '', playerIds: [...r.playerIds] })),
		flights: (trip?.flights ?? []).map((x) => ({ id: x.id, airline: x.airline ?? '', number: x.number ?? '', from: x.from ?? '', to: x.to ?? '', departsAt: toLocalInput(x.departsAt), arrivesAt: toLocalInput(x.arrivesAt), notes: x.notes ?? '', everyone: x.everyone, playerIds: [...x.playerIds] })),
		chaperones: (trip?.chaperones ?? []).map((c) => ({ name: c.name, phone: c.phone ?? '', role: c.role ?? '' })),
		eventIds: trip?.eventIds ?? (eventId ? [eventId] : [])
	})));
	let error = $state('');
	let busy = $state(false);

	const upcoming = $derived(events.filter((e) => Date.parse(e.endsAt) > Date.now() - 86400_000 || f.eventIds.includes(e.id)));
	const roomed = $derived(new Set(f.rooms.flatMap((r) => r.playerIds)));
	const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		busy = true;
		const body = {
			title: f.title,
			notes: f.notes || null,
			hotel: { ...f.hotel, checkIn: fromLocalInput(f.hotel.checkIn), checkOut: fromLocalInput(f.hotel.checkOut) },
			rooms: f.rooms,
			flights: f.flights.map((x) => ({ ...x, departsAt: fromLocalInput(x.departsAt), arrivesAt: fromLocalInput(x.arrivesAt) })),
			chaperones: f.chaperones,
			eventIds: f.eventIds,
			notify: true
		};
		try {
			onsaved(trip ? await api.patch<Trip>(`/trips/${trip.id}`, body) : await api.post<Trip>(`/teams/${teamId}/trips`, body));
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}
	async function remove() {
		if (!trip || !confirm(`Delete “${trip.title}”? Families won’t see the hotel, rooms or flights any more.`)) return;
		await api.del(`/trips/${trip.id}`);
		onsaved(null);
	}
</script>

<form class="stack editor" onsubmit={save}>
	<h3>{trip ? 'Edit trip' : 'Plan a trip'}</h3>
	<label class="field">Name <input bind:value={f.title} required placeholder="Surf Cup weekend" /></label>
	{#if upcoming.length}
		<div class="stack" style="gap:6px">
			<span class="section-title">Events on this trip</span>
			<div class="row wrap">
				{#each upcoming as e (e.id)}
					<button type="button" class="chip" class:sel={f.eventIds.includes(e.id)} onclick={() => (f.eventIds = toggle(f.eventIds, e.id))}>{shortDate(e.startsAt)} · {e.opponent ? `vs. ${e.opponent}` : e.title ?? e.type}</button>
				{/each}
			</div>
		</div>
	{/if}

	<fieldset class="stack">
		<legend class="section-title">Hotel</legend>
		<div class="grid">
			<label class="field">Name <input bind:value={f.hotel.name} placeholder="Hilton Del Mar" /></label>
			<label class="field">Phone <input type="tel" bind:value={f.hotel.phone} /></label>
		</div>
		<label class="field">Address <input bind:value={f.hotel.address} placeholder="Street, city" /></label>
		<div class="grid">
			<label class="field">Check in <input type="datetime-local" bind:value={f.hotel.checkIn} /></label>
			<label class="field">Check out <input type="datetime-local" bind:value={f.hotel.checkOut} /></label>
		</div>
	</fieldset>

	<fieldset class="stack">
		<legend class="section-title">Flights</legend>
		{#each f.flights as x, i (x.id)}
			<div class="item stack">
				<div class="grid">
					<label class="field">Airline <input bind:value={x.airline} placeholder="Southwest" /></label>
					<label class="field">Flight <input bind:value={x.number} placeholder="WN 1432" /></label>
					<label class="field">From <input bind:value={x.from} placeholder="SFO" /></label>
					<label class="field">To <input bind:value={x.to} placeholder="SAN" /></label>
					<label class="field">Departs <input type="datetime-local" bind:value={x.departsAt} /></label>
					<label class="field">Arrives <input type="datetime-local" bind:value={x.arrivesAt} /></label>
				</div>
				<label class="field">Notes <input bind:value={x.notes} placeholder="Meet at gate B12 an hour early" /></label>
				<label class="row small"><input type="checkbox" bind:checked={x.everyone} style="width:auto" /> Whole team on this flight</label>
				{#if !x.everyone}
					<div class="row wrap">{#each roster as p (p.playerId)}<button type="button" class="chip" class:sel={x.playerIds.includes(p.playerId)} onclick={() => (x.playerIds = toggle(x.playerIds, p.playerId))}>{p.name}</button>{/each}</div>
				{/if}
				<div><button type="button" class="small ghost danger" onclick={() => f.flights.splice(i, 1)}>Remove flight</button></div>
			</div>
		{/each}
		<div><button type="button" class="small" onclick={() => f.flights.push({ id: key(), airline: '', number: '', from: '', to: '', departsAt: '', arrivesAt: '', notes: '', everyone: true, playerIds: [] })}>+ Add a flight</button></div>
	</fieldset>

	<fieldset class="stack">
		<legend class="section-title">Rooms</legend>
		{#each f.rooms as r, i (r.id)}
			<div class="item stack">
				<div class="grid">
					<label class="field">Room <input bind:value={r.name} placeholder="Room 214" /></label>
					<label class="field">Chaperone in the room <input bind:value={r.chaperone} placeholder="Optional" /></label>
				</div>
				<div class="row wrap">
					{#each roster as p (p.playerId)}
						{#if r.playerIds.includes(p.playerId) || !roomed.has(p.playerId)}
							<button type="button" class="chip" class:sel={r.playerIds.includes(p.playerId)} onclick={() => (r.playerIds = toggle(r.playerIds, p.playerId))}>{p.name}</button>
						{/if}
					{/each}
				</div>
				<div><button type="button" class="small ghost danger" onclick={() => f.rooms.splice(i, 1)}>Remove room</button></div>
			</div>
		{/each}
		<div class="row"><button type="button" class="small" onclick={() => f.rooms.push({ id: key(), name: `Room ${f.rooms.length + 1}`, chaperone: '', playerIds: [] })}>+ Add a room</button>
			{#if roster.length - roomed.size > 0 && f.rooms.length}<span class="tiny faint">{roster.length - roomed.size} not in a room yet</span>{/if}</div>
	</fieldset>

	<fieldset class="stack">
		<legend class="section-title">Chaperones</legend>
		{#each f.chaperones as c, i}
			<div class="grid">
				<label class="field">Name <input bind:value={c.name} /></label>
				<label class="field">Phone <input type="tel" bind:value={c.phone} /></label>
				<label class="field">Role <input bind:value={c.role} placeholder="Team mom, driver…" /></label>
				<div style="align-self:end"><button type="button" class="small ghost danger" onclick={() => f.chaperones.splice(i, 1)}>Remove</button></div>
			</div>
		{/each}
		<div><button type="button" class="small" onclick={() => f.chaperones.push({ name: '', phone: '', role: '' })}>+ Add a chaperone</button></div>
	</fieldset>

	<label class="field">Notes for families <textarea rows="3" bind:value={f.notes} placeholder="Pack two uniforms. Curfew 10pm."></textarea></label>
	{#if error}<div class="error-box">{error}</div>{/if}
	<div class="row wrap">
		<button class="primary" disabled={busy}>{trip ? 'Save and tell the team' : 'Post trip'}</button>
		<button type="button" class="ghost" onclick={oncancel}>Cancel</button>
		{#if trip}<button type="button" class="ghost danger" onclick={remove}>Delete trip</button>{/if}
	</div>
</form>

<style>
	.editor fieldset { border: none; padding: 10px 0 0; margin: 0; border-top: 1px solid var(--border); }
	.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
	.item { background: var(--surface-2); border-radius: var(--radius-sm); padding: 10px; gap: 8px; }
</style>
