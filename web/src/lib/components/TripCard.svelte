<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import Icon from './Icon.svelte';
	import { dateTime, shortDate, time } from '#lib/format.ts';
	import { api, errorText } from '#lib/client/api.ts';
	import type { Trip, TripCheckin } from '#lib/types.ts';

	let { trip: initial, mine = [], onedit }: { trip: Trip; mine?: string[]; onedit?: () => void } = $props();
	let override = $state<Trip | null>(null);
	const trip = $derived(override?.id === initial.id && override.updatedAt >= initial.updatedAt ? override : initial);
	let error = $state('');
	let cost = $state({ open: false, amount: '', split: false, title: '' });
	const STAGES: [TripCheckin['stage'], string][] = [['departed', tr("On the way")], ['landed', tr("Landed")], ['hotel', tr("At the hotel")], ['home', tr("Home")]];

	async function act(fn: () => Promise<Trip>) {
		error = '';
		try { override = await fn(); } catch (e) { error = errorText(e); }
	}
	const tick = (itemId: string, playerId: string, checked: boolean) => act(() => api.post(`/trips/${trip.id}/checks`, { itemId, playerId, checked }));
	const checkAll = (stage: string) => act(() => api.post(`/trips/${trip.id}/checkins`, { stage }));
	const checkOne = (stage: string, playerId: string, on: boolean) =>
		act(() => (on ? api.post(`/trips/${trip.id}/checkins`, { stage, playerIds: [playerId] }) : api.del(`/trips/${trip.id}/checkins/${playerId}/${stage}`)));
	function charge(e: SubmitEvent) {
		e.preventDefault();
		const cents = Math.round(Number(cost.amount) * 100);
		act(() => api.post(`/trips/${trip.id}/charge`, { amountCents: cents, split: cost.split, title: cost.title || undefined })).then(() => (cost.open = false));
	}
	const has = (p: string, stage: string) => trip.checkins.some((c) => c.playerId === p && c.stage === stage);
	const latest = (p: string) => STAGES.filter(([s]) => has(p, s)).at(-1)?.[1] ?? null;
	const maps = (a: string) => `https://maps.apple.com/?q=${encodeURIComponent(a)}`;
	const myRoom = $derived(trip.rooms.find((r) => r.playerIds.some((p) => mine.includes(p))));
</script>

<div class="trip stack">
	<div class="row between wrap">
		<div class="stack" style="gap:2px">
			<span class="kicker">{tr("Travel")}</span>
			<h3>{trip.title}</h3>
		</div>
		{#if trip.canEdit && onedit}<button class="small" onclick={onedit}><Icon name="edit" size={14} /> {tr("Edit trip")}</button>{/if}
	</div>
	{#if trip.notes}<p class="small note">{trip.notes}</p>{/if}
	{#if error}<div class="error-box">{error}</div>{/if}

	{#if trip.itinerary.length}
		<div class="block">
			<span class="section-title">{tr("Weekend plan")}</span>
			{#each trip.itinerary as it, i (i)}
				{#if i === 0 || shortDate(it.at) !== shortDate(trip.itinerary[i - 1].at)}<div class="day">{shortDate(it.at)}</div>{/if}
				<div class="it">
					<span class="t">{time(it.at)}</span>
					<span class="grow">
						{#if it.eventId}<a href="/events/{it.eventId}"><b>{it.title}</b></a>{:else}<b>{it.title}</b>{/if}
						{#if it.detail}<span class="small muted"> · {it.detail}</span>{/if}
						{#if it.leaveAt}<br /><span class="small leave">{tr("Leave the hotel by {0} · about {1} min drive", [time(it.leaveAt), it.driveMinutes])}</span>{/if}
					</span>
				</div>
			{/each}
		</div>
	{/if}

	{#if trip.travelers.length && (trip.canEdit || trip.checkins.some((c) => mine.includes(c.playerId)))}
		<div class="block">
			<span class="section-title">{tr("Check-in")}</span>
			{#if trip.canEdit}
				<div class="row wrap">{#each STAGES as [s, label] (s)}<button class="small" onclick={() => checkAll(s)}>{tr("Everyone {0}", [label.toLowerCase()])}</button>{/each}</div>
				<div class="checkins">
					{#each trip.travelers as p (p.playerId)}
						<div class="row small"><span class="grow">{p.name}</span>
							{#each STAGES as [s, label] (s)}<button class="chip tiny" class:sel={has(p.playerId, s)} onclick={() => checkOne(s, p.playerId, !has(p.playerId, s))}>{tr(label)}</button>{/each}
						</div>
					{/each}
				</div>
				<p class="tiny faint">{tr("Each player's parents get a notification as you tick them off.")}</p>
			{:else}
				{#each trip.travelers.filter((p) => mine.includes(p.playerId)) as p (p.playerId)}
					<div class="small"><b>{p.name}</b>: {latest(p.playerId) ?? tr("not checked in yet")}</div>
				{/each}
			{/if}
		</div>
	{/if}

	{#if trip.checklist.length}
		<div class="block">
			<span class="section-title">{tr("Packing list")}</span>
			{#each trip.checklist as c (c.id)}
				<div class="row small check">
					<span class="grow">{tr(c.label)}</span>
					{#each c.mine as m (m.playerId)}
						<label class="row tiny"><input type="checkbox" style="width:auto" checked={m.checked} onchange={(e) => tick(c.id, m.playerId, e.currentTarget.checked)} /> {c.mine.length > 1 ? m.name.split(' ')[0] : tr("Packed")}</label>
					{/each}
					{#if trip.canEdit}<span class="tiny faint">{c.done}/{trip.travelers.length}</span>{/if}
				</div>
			{/each}
		</div>
	{/if}

	{#if trip.canEdit}
		<div class="block">
			<span class="section-title">{tr("Costs")}</span>
			{#if trip.chargeId}
				<a class="small" href="/payments">{tr("Families have been asked to pay. See who's paid on the team page.")}</a>
			{:else if cost.open}
				<form class="stack" onsubmit={charge}>
					<div class="row wrap">
						<label class="field">{tr("Amount ($)")} <input inputmode="decimal" bind:value={cost.amount} required placeholder="350" /></label>
						<label class="field">{tr("Name")} <input bind:value={cost.title} placeholder={tr("{0}: travel", [trip.title])} /></label>
					</div>
					<label class="row small"><input type="checkbox" style="width:auto" bind:checked={cost.split} /> {tr("This is the total. It's split between the families of the {0} travelers.", [trip.travelers.length])}</label>
					<div class="row"><button class="primary small">{tr("Ask families")}</button><button type="button" class="ghost small" onclick={() => (cost.open = false)}>{tr("Cancel")}</button></div>
				</form>
			{:else}
				<button class="small" onclick={() => (cost.open = true)}>{tr("Request trip costs")}</button>
			{/if}
		</div>
	{/if}

	{#if trip.hotel}
		<div class="block">
			<span class="section-title">{tr("Hotel")}</span>
			<div class="bold">{trip.hotel.name ?? tr("Hotel")}</div>
			{#if trip.hotel.address}<a class="small" href={maps(trip.hotel.address)} target="_blank" rel="noopener">{trip.hotel.address}</a>{/if}
			<div class="small muted">{[trip.hotel.checkIn && `Check in ${dateTime(trip.hotel.checkIn)}`, trip.hotel.checkOut && `Check out ${dateTime(trip.hotel.checkOut)}`].filter(Boolean).join(' · ')}</div>
			{#if trip.hotel.phone}<a class="small" href="tel:{trip.hotel.phone}">{trip.hotel.phone}</a>{/if}
		</div>
	{/if}

	{#if trip.flights.length}
		<div class="block">
			<span class="section-title">{tr("Flights")}</span>
			{#each trip.flights as f (f.id)}
				<div class="flight">
					<div class="row between wrap">
						<span class="bold">{[f.airline, f.number].filter(Boolean).join(' ') || tr("Flight")}</span>
						<span class="small"><b>{f.from ?? '?'}</b> → <b>{f.to ?? '?'}</b></span>
					</div>
					<div class="small muted">{[f.departsAt && `Departs ${shortDate(f.departsAt)}, ${time(f.departsAt)}`, f.arrivesAt && `arrives ${time(f.arrivesAt)}`].filter(Boolean).join(' · ')}</div>
					<div class="small">{f.everyone ? tr("Whole team") : f.people.map((p) => p.name).join(', ') || tr("No one assigned yet")}</div>
					{#if f.notes}<div class="tiny faint">{f.notes}</div>{/if}
				</div>
			{/each}
		</div>
	{/if}

	{#if trip.rooms.length}
		<div class="block">
			<span class="section-title">{tr("Rooms")}</span>
			{#if myRoom}<p class="small badge ok" style="padding:6px 10px; width:fit-content">{tr("Your player is in {0}", [myRoom.name])}</p>{/if}
			<div class="rooms">
				{#each trip.rooms as r (r.id)}
					<div class="room" class:mine={r === myRoom}>
						<div class="bold">{r.name}</div>
						{#if r.chaperone}<div class="tiny muted">{tr("Chaperone: {0}", [r.chaperone])}</div>{/if}
						<div class="small">{r.people.map((p) => p.name).join(', ') || '—'}</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	{#if trip.chaperones.length}
		<div class="block">
			<span class="section-title">{tr("Chaperones")}</span>
			{#each trip.chaperones as c}
				<div class="row small"><span class="grow"><b>{c.name}</b>{c.role ? ` · ${c.role}` : ''}</span>{#if c.phone}<a href="tel:{c.phone}">{c.phone}</a>{/if}</div>
			{/each}
		</div>
	{/if}

	{#if trip.events.length > 1}
		<div class="block">
			<span class="section-title">{tr("On this trip")}</span>
			{#each trip.events as e (e.id)}<a class="small" href="/events/{e.id}">{shortDate(e.startsAt)} {time(e.startsAt)} · {tr(e.label)}</a>{/each}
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
	.day { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .06em; font-size: .8rem; color: var(--muted); margin-top: 6px; }
	.it { display: flex; gap: 10px; padding: 3px 0; }
	.it .t { width: 72px; flex: none; font-variant-numeric: tabular-nums; color: var(--muted); }
	.leave { color: var(--accent); font-weight: 600; }
	.checkins { display: flex; flex-direction: column; gap: 4px; }
	.check { gap: 10px; padding: 2px 0; }
	.note { margin: 0; padding: 8px 10px; background: var(--surface-2); border-radius: var(--radius-sm); }
</style>
