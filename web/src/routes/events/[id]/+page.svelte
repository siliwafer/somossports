<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import EventExtras from '#lib/components/EventExtras.svelte';
	import EventTravel from '#lib/components/EventTravel.svelte';
	import GameScore from '#lib/components/GameScore.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { dateTime, time, eventTypeLabel, eventShareText } from '#lib/format.ts';
	import type { EventDetail } from '#lib/types.ts';
	import RsvpButtons from '#lib/components/RsvpButtons.svelte';
	import { shareOrCopy, canShareNatively } from '#lib/client/share.ts';
	import { onMount } from 'svelte';

	let { data } = $props();
	// Local copy so actions can update it from API responses; reset when navigation reloads data.
	let ev = $state<EventDetail>(untrack(() => data.event));
	$effect(() => {
		ev = data.event;
	});

	let error = $state('');
	let attendanceMode = $state(false);
	let showRideForm = $state(false);
	let ride = $state({ direction: 'both' as 'to' | 'from' | 'both', seats: 3, note: '', playerIds: [] as string[] });
	let joinFor = $state<Record<string, string>>({});

	async function act(fn: () => Promise<EventDetail | void>) {
		error = '';
		try {
			const res = await fn();
			if (res) ev = res;
		} catch (e) {
			error = errorText(e);
		}
	}

	const reload = () => act(() => api.get<EventDetail>(`/events/${ev.id}`));
	const cancel = (weather: boolean) => {
		const reason = prompt(weather ? tr("Add a note for families (optional)") : tr("Reason for cancelling (optional)")) ;
		if (reason === null) return;
		act(() => api.post<EventDetail>(`/events/${ev.id}/cancel`, { reason: reason || null, weather }));
	};
	const restore = () => act(() => api.post<EventDetail>(`/events/${ev.id}/restore`));
	async function remove() {
		if (!confirm(tr("Delete this event for everyone? This cannot be undone."))) return;
		await act(() => api.del(`/events/${ev.id}`));
		if (!error) goto('/');
	}
	const mark = (playerId: string, present: boolean) =>
		act(() => api.put<EventDetail>(`/events/${ev.id}/attendance`, { marks: [{ playerId, present }] }));
	const markAll = () =>
		act(() => api.put<EventDetail>(`/events/${ev.id}/attendance`, { marks: ev.rsvps.filter((r) => r.status === 'yes').map((r) => ({ playerId: r.playerId, present: true })) }));
	async function offer(e: SubmitEvent) {
		e.preventDefault();
		await act(() => api.post<EventDetail>(`/events/${ev.id}/rides`, ride));
		if (!error) showRideForm = false;
	}
	const join = (rideId: string) => act(() => api.post<EventDetail>(`/rides/${rideId}/passengers`, { playerId: joinFor[rideId] ?? ev.players[0]?.id }));
	const leave = (rideId: string, playerId: string) => act(() => api.del<EventDetail>(`/rides/${rideId}/passengers/${playerId}`));
	const dropRide = (rideId: string) => confirm(tr("Cancel your ride? Families riding with you will be notified.")) && act(() => api.del<EventDetail>(`/rides/${rideId}`));

	let copied = $state(false);
	let native = $state(false);
	onMount(() => (native = canShareNatively()));
	async function share() {
		const r = await shareOrCopy({ text: eventShareText(ev) });
		if (r !== 'copied') return;
		copied = true;
		setTimeout(() => (copied = false), 1800);
	}

	const dirLabel = { to: tr("There"), from: tr("Home"), both: tr("There & back") };
	const statusLabel = { yes: 'Going', no: "Can't go", maybe: 'Maybe' } as const;
</script>

<svelte:head><title>{tr("{0} · Somos Sports", [ev.displayTitle])}</title></svelte:head>

<div class="stack" style="gap:16px; max-width:760px">
	<div class="row between">
		<a href="/" class="back">{tr("← Schedule")}</a>
		<button class="small" onclick={share} title={native ? tr("Share details") : tr("Copy details")}><Icon name="share" size={15} /> {copied ? tr("Copied") : native ? tr("Share") : tr("Copy details")}</button>
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}

	<div class="card pad stack hero" style="--c:{ev.players[0]?.color ?? ev.teamColor}">
		<div class="row wrap" style="gap:6px">
			<span class="chip"><span class="dot" style="background:{ev.teamColor}"></span>{ev.teamName}</span>
			<span class="kicker">{eventTypeLabel(ev.type, ev.sport)}</span>
			{#if ev.status === 'cancelled'}<span class="badge danger">{tr("Cancelled{0}", [ev.cancelReason ? ` · ${ev.cancelReason}` : ''])}</span>{/if}
		</div>
		<h1 class:strike={ev.status === 'cancelled'}>{ev.displayTitle.replace(/^CANCELLED: /, '')}</h1>
		<div class="facts">
			<div><span class="lbl">{tr("When")}</span><span class="bold">{dateTime(ev.startsAt)} – {time(ev.endsAt)}</span></div>
			{#if ev.arriveAt}<div><span class="lbl">{tr("Arrive by")}</span><span class="bold">{time(ev.arriveAt)}</span></div>{/if}
			<div>
				<span class="lbl">{tr("Where")}</span>
				<span class="bold">{ev.locationName ?? 'TBD'}</span>
				{#if ev.address}<span class="small muted">{ev.address}</span>{/if}
				{#if ev.mapsUrl}<a class="small" href={ev.mapsUrl} target="_blank" rel="noopener">{tr("Open in Maps ↗")}</a>{/if}
			</div>
		</div>
		{#if ev.notes}<div class="note"><Icon name="note" size={16} /> <span>{ev.notes}</span></div>{/if}
		{#if ev.conflicts.length}
			<div class="badge warn" style="padding:8px 12px; font-family:var(--font); text-transform:none; letter-spacing:0; font-size:.88rem; line-height:1.3">
				<Icon name="alert" size={14} /> {tr("Overlaps with {0}", [ev.conflicts.map((c) => c.displayTitle).join(', ')])}
			</div>
		{/if}
		{#if ev.canManage}
			<div class="row wrap" style="border-top:1px solid var(--border); padding-top:12px">
				<a class="btn small" href="/events/{ev.id}/edit">{tr("Edit")}</a>
				{#if ev.matchId}<span class="small muted">{tr("League game: the league sets the time and place.")}</span>{/if}
				{#if ev.status === 'scheduled'}
					{#if !ev.matchId}<button class="small" onclick={() => cancel(false)}>{tr("Cancel event")}</button>{/if}
					<button class="small" onclick={() => cancel(true)}><Icon name="storm" size={16} /> {tr("Cancel for weather")}</button>
				{:else}
					<button class="small" onclick={restore}>{tr("Restore event")}</button>
				{/if}
				{#if !ev.matchId}<button class="small danger" onclick={remove}>{tr("Delete")}</button>{/if}
			</div>
		{/if}
	</div>

	{#if ev.type === 'game' || ev.type === 'tournament'}<GameScore eventId={ev.id} />{/if}
	<EventTravel {ev} />
	<EventExtras {ev} />

	{#if ev.players.length && ev.status === 'scheduled' && Date.parse(ev.startsAt) > Date.now()}
		<section class="card pad stack">
			<h2>{tr("Your RSVP")}</h2>
			{#each ev.players as p (p.id)}
				<RsvpButtons eventId={ev.id} player={p} onchange={reload} />
			{/each}
		</section>
	{/if}

	<section class="card pad stack">
		<div class="row between wrap">
			<h2>{tr("Who's coming")}</h2>
			<div class="row small" style="gap:10px">
				<span class="badge ok">{tr("{0} going", [ev.counts.yes])}</span>
				<span class="badge warn">{tr("{0} maybe", [ev.counts.maybe])}</span>
				<span class="badge danger">{tr("{0} out", [ev.counts.no])}</span>
				<span class="faint">{tr("{0} no reply", [ev.counts.none])}</span>
			</div>
		</div>
		{#if ev.canManage}
			<div class="row">
				<button class="small" class:primary={attendanceMode} onclick={() => (attendanceMode = !attendanceMode)}>
					{#if !attendanceMode}<Icon name="check" size={16} />{/if} {attendanceMode ? tr("Done taking attendance") : tr("Take attendance")}
				</button>
				{#if attendanceMode}<button class="small" onclick={markAll}>{tr("Mark all \"going\" present")}</button>{/if}
			</div>
		{/if}
		<ul class="roster">
			{#each ev.rsvps as r (r.playerId)}
				<li class="row">
					<span class="grow">{r.firstName} {r.lastName}{#if r.note}<span class="small muted"> · “{r.note}”</span>{/if}</span>
					{#if attendanceMode}
						<button class="small" class:primary={r.present === true} onclick={() => mark(r.playerId, true)}>{tr("Present")}</button>
						<button class="small" class:danger={r.present === false} onclick={() => mark(r.playerId, false)}>{tr("Absent")}</button>
					{:else}
						{#if r.present !== null}<span class="badge {r.present ? 'ok' : 'danger'}">{r.present ? tr("Attended") : tr("Absent")}</span>{/if}
						<span class="small {r.status === 'yes' ? 'ok' : r.status === 'no' ? 'no' : r.status === 'maybe' ? 'maybe' : 'faint'}">{r.status ? tr(statusLabel[r.status]) : '—'}</span>
					{/if}
				</li>
			{/each}
		</ul>
	</section>

	<section class="card pad stack">
		<div class="row between">
			<h2>{tr("Rides")}</h2>
			{#if ev.canDrive && ev.status === 'scheduled' && !ev.rides.some((r) => r.isMine)}
				<button class="small primary" onclick={() => (showRideForm = !showRideForm)}>{tr("I can drive")}</button>
			{/if}
		</div>
		{#if showRideForm}
			<form class="stack ridebox" onsubmit={offer}>
				<div class="grid-2">
					<label class="field">{tr("Direction")}
						<select bind:value={ride.direction}><option value="both">{tr("There & back")}</option><option value="to">{tr("There only")}</option><option value="from">{tr("Home only")}</option></select>
					</label>
					<label class="field">{tr("Free seats")} <input type="number" min="1" max="12" bind:value={ride.seats} /></label>
				</div>
				<label class="field">{tr("Note")} <input bind:value={ride.note} placeholder={tr("Leaving from… at…")} /></label>
				{#if ev.players.length}
					<div class="row wrap small">{tr("Already taking:")}
						{#each ev.players as p (p.id)}<label class="row"><input type="checkbox" value={p.id} bind:group={ride.playerIds} />{p.firstName}</label>{/each}
					</div>
				{/if}
				<div class="row"><button class="primary small">{tr("Offer ride")}</button><button type="button" class="small ghost" onclick={() => (showRideForm = false)}>{tr("Cancel")}</button></div>
			</form>
		{/if}
		{#each ev.rides as r (r.id)}
			<div class="ride">
				<div class="row between wrap">
					<span><span class="bold">{r.driverName}</span> <span class="muted small">{tr("· {0} · {1} of {2} seats free", [dirLabel[r.direction], r.seatsLeft, r.seats])}</span></span>
					{#if r.isMine}<button class="small danger" onclick={() => dropRide(r.id)}>{tr("Can't drive")}</button>{/if}
				</div>
				{#if r.note}<p class="small muted">{r.note}</p>{/if}
				<div class="row wrap small" style="gap:6px">
					{#each r.passengers as p (p.playerId)}
						<span class="chip">{p.firstName}
							{#if r.isMine || ev.players.some((x) => x.id === p.playerId)}<button class="x" aria-label={tr("Remove {0}", [p.firstName])} onclick={() => leave(r.id, p.playerId)}>×</button>{/if}
						</span>
					{/each}
					{#if !r.isMine && r.seatsLeft > 0 && ev.players.some((p) => p.canRsvp && !r.passengers.some((x) => x.playerId === p.id))}
						<select class="mini" bind:value={joinFor[r.id]}>
							{#each ev.players.filter((p) => !r.passengers.some((x) => x.playerId === p.id)) as p (p.id)}<option value={p.id}>{p.firstName}</option>{/each}
						</select>
						<button class="small" onclick={() => join(r.id)}>{tr("Book seat")}</button>
					{/if}
				</div>
			</div>
		{:else}
			{#if !showRideForm}<p class="muted small">{tr("No one has offered a ride yet.")}</p>{/if}
		{/each}
	</section>
</div>

<style>
	.strike { text-decoration: line-through; color: var(--muted); }
	.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); border-top: 1.5px solid var(--rule); border-bottom: 1.5px solid var(--rule); }
	.facts > div { display: flex; flex-direction: column; gap: 3px; padding: 12px 14px 12px 0; }
	.facts > div + div { border-left: 1px solid var(--border); padding-left: 14px; }
	.lbl { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .1em; font-size: .9rem; color: var(--accent); }
	.note { display: flex; gap: 8px; align-items: baseline; background: var(--warn-soft); padding: 10px 12px; border-radius: var(--radius-sm); border-left: 3px solid var(--warn); }
	.roster { list-style: none; margin: 0; padding: 0; }
	.roster li { padding: 8px 0; border-bottom: 1px solid var(--border); }
	.roster li:last-child { border-bottom: none; }
	.ok { color: var(--ok); font-weight: 600; }
	.no { color: var(--danger); font-weight: 600; }
	.maybe { color: var(--warn); font-weight: 600; }
	.ride { padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); display: flex; flex-direction: column; gap: 6px; }
	.ridebox { background: var(--surface-2); padding: 12px; border-radius: var(--radius-sm); }
	.x { border: none; background: none; padding: 0 0 0 4px; font-size: 1rem; line-height: 1; }
	select.mini { width: auto; padding: 3px 6px; font-size: 0.8rem; }
</style>
