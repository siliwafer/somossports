<script lang="ts">
	import Icon from './Icon.svelte';
	import { dateTime, shortDate, time } from '#lib/format.ts';
	import type { Trip } from '#lib/types.ts';

	let { trip, mine = [], onedit }: { trip: Trip; mine?: string[]; onedit?: () => void } = $props();
	const maps = (a: string) => `https://maps.apple.com/?q=${encodeURIComponent(a)}`;
	const myRoom = $derived(trip.rooms.find((r) => r.playerIds.some((p) => mine.includes(p))));
</script>

<div class="trip stack">
	<div class="row between wrap">
		<div class="stack" style="gap:2px">
			<span class="kicker">Travel</span>
			<h3>{trip.title}</h3>
		</div>
		{#if trip.canEdit && onedit}<button class="small" onclick={onedit}><Icon name="edit" size={14} /> Edit trip</button>{/if}
	</div>
	{#if trip.notes}<p class="small note">{trip.notes}</p>{/if}

	{#if trip.hotel}
		<div class="block">
			<span class="section-title">Hotel</span>
			<div class="bold">{trip.hotel.name ?? 'Hotel'}</div>
			{#if trip.hotel.address}<a class="small" href={maps(trip.hotel.address)} target="_blank" rel="noopener">{trip.hotel.address}</a>{/if}
			<div class="small muted">{[trip.hotel.checkIn && `Check in ${dateTime(trip.hotel.checkIn)}`, trip.hotel.checkOut && `Check out ${dateTime(trip.hotel.checkOut)}`].filter(Boolean).join(' · ')}</div>
			{#if trip.hotel.phone}<a class="small" href="tel:{trip.hotel.phone}">{trip.hotel.phone}</a>{/if}
		</div>
	{/if}

	{#if trip.flights.length}
		<div class="block">
			<span class="section-title">Flights</span>
			{#each trip.flights as f (f.id)}
				<div class="flight">
					<div class="row between wrap">
						<span class="bold">{[f.airline, f.number].filter(Boolean).join(' ') || 'Flight'}</span>
						<span class="small"><b>{f.from ?? '?'}</b> → <b>{f.to ?? '?'}</b></span>
					</div>
					<div class="small muted">{[f.departsAt && `Departs ${shortDate(f.departsAt)}, ${time(f.departsAt)}`, f.arrivesAt && `arrives ${time(f.arrivesAt)}`].filter(Boolean).join(' · ')}</div>
					<div class="small">{f.everyone ? 'Whole team' : f.people.map((p) => p.name).join(', ') || 'No one assigned yet'}</div>
					{#if f.notes}<div class="tiny faint">{f.notes}</div>{/if}
				</div>
			{/each}
		</div>
	{/if}

	{#if trip.rooms.length}
		<div class="block">
			<span class="section-title">Rooms</span>
			{#if myRoom}<p class="small badge ok" style="padding:6px 10px; width:fit-content">Your player is in {myRoom.name}</p>{/if}
			<div class="rooms">
				{#each trip.rooms as r (r.id)}
					<div class="room" class:mine={r === myRoom}>
						<div class="bold">{r.name}</div>
						{#if r.chaperone}<div class="tiny muted">Chaperone: {r.chaperone}</div>{/if}
						<div class="small">{r.people.map((p) => p.name).join(', ') || '—'}</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	{#if trip.chaperones.length}
		<div class="block">
			<span class="section-title">Chaperones</span>
			{#each trip.chaperones as c}
				<div class="row small"><span class="grow"><b>{c.name}</b>{c.role ? ` · ${c.role}` : ''}</span>{#if c.phone}<a href="tel:{c.phone}">{c.phone}</a>{/if}</div>
			{/each}
		</div>
	{/if}

	{#if trip.events.length > 1}
		<div class="block">
			<span class="section-title">On this trip</span>
			{#each trip.events as e (e.id)}<a class="small" href="/events/{e.id}">{shortDate(e.startsAt)} {time(e.startsAt)} · {e.label}</a>{/each}
		</div>
	{/if}
</div>

<style>
	.trip { gap: 12px; }
	.block { display: flex; flex-direction: column; gap: 4px; padding-top: 10px; border-top: 1px solid var(--border); }
	.flight { padding: 6px 0; display: flex; flex-direction: column; gap: 2px; }
	.flight + .flight { border-top: 1px dashed var(--border); }
	.rooms { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px; }
	.room { background: var(--surface-2); border-radius: var(--radius-sm); padding: 8px 10px; }
	.room.mine { outline: 2px solid var(--ok); }
	.note { margin: 0; padding: 8px 10px; background: var(--surface-2); border-radius: var(--radius-sm); }
</style>
