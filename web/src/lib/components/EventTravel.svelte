<script lang="ts">
	import { api, errorText } from '#lib/client/api.ts';
	import Icon from './Icon.svelte';
	import TripCard from './TripCard.svelte';
	import TripEditor from './TripEditor.svelte';
	import type { EventDetail, Scout, TeamEvent, Trip } from '#lib/types.ts';

	let { ev }: { ev: EventDetail } = $props();
	let trip = $state<Trip | null>(null);
	let scouts = $state<Scout[]>([]);
	let canEditScouts = $state(false);
	let editing = $state(false);
	let teamEvents = $state<TeamEvent[]>([]);
	let adding = $state(false);
	let s = $state({ name: '', organization: '', title: '', email: '', notes: '' });
	let error = $state('');

	async function load() {
		trip = (await api.get<{ trip: Trip | null }>(`/events/${ev.id}/trip`)).trip;
		const r = await api.get<{ scouts: Scout[]; canEdit: boolean }>(`/events/${ev.id}/scouts`);
		scouts = r.scouts;
		canEditScouts = r.canEdit;
	}
	$effect(() => {
		ev.id;
		load();
	});

	async function startTrip() {
		teamEvents = await api.get<TeamEvent[]>(`/events?scope=team&scopeId=${ev.teamId}`);
		editing = true;
	}
	async function addScout(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			scouts = (await api.post<{ scouts: Scout[] }>(`/events/${ev.id}/scouts`, s)).scouts;
			s = { name: '', organization: '', title: '', email: '', notes: '' };
			adding = false;
		} catch (err) {
			error = errorText(err);
		}
	}
	async function removeScout(x: Scout) {
		if (!confirm(`Remove ${x.name}?`)) return;
		await api.del(`/scouts/${x.id}`);
		scouts = scouts.filter((y) => y.id !== x.id);
	}
	const mine = $derived(ev.players.map((p) => p.id));
	const showScouts = $derived(scouts.length > 0 || canEditScouts);
</script>

{#if editing}
	<section class="card pad">
		<TripEditor teamId={ev.teamId} {trip} roster={trip?.roster ?? ev.rsvps.map((r) => ({ playerId: r.playerId, name: `${r.firstName} ${r.lastName}` }))} events={teamEvents} eventId={ev.id}
			onsaved={(t) => { trip = t; editing = false; }} oncancel={() => (editing = false)} />
	</section>
{:else if trip}
	<section class="card pad"><TripCard {trip} {mine} onedit={startTrip} /></section>
{:else if ev.canManage && ev.status === 'scheduled' && (ev.travel || ev.homeAway === 'away' || ev.type === 'tournament' || ev.type === 'expo')}
	<section class="card pad row between wrap">
		<span class="small muted">{ev.travel ? 'This one’s a long way from home.' : 'Traveling for this one?'} Post the hotel, rooms, flights and chaperones.</span>
		<button class="small" onclick={startTrip}><Icon name="plus" size={14} /> Plan a trip</button>
	</section>
{/if}

{#if showScouts}
	<section class="card pad stack">
		<div class="row between wrap">
			<h2>Scouts coming <span class="faint small">{scouts.length || ''}</span></h2>
			{#if canEditScouts && !adding}<button class="small" onclick={() => (adding = true)}><Icon name="plus" size={14} /> Add a scout</button>{/if}
		</div>
		{#each scouts as x (x.id)}
			<div class="row scout">
				<span class="avatar">{(x.organization ?? x.name)[0]}</span>
				<div class="grow">
					<div class="bold">{x.name}{#if x.title}<span class="muted small"> · {x.title}</span>{/if}</div>
					<div class="small">{x.organization ?? ''}{#if x.email}{x.organization ? ' · ' : ''}<a href="mailto:{x.email}">{x.email}</a>{/if}</div>
					{#if x.notes}<div class="tiny faint">{x.notes}</div>{/if}
				</div>
				{#if canEditScouts}<button class="small ghost danger" onclick={() => removeScout(x)}>Remove</button>{/if}
			</div>
		{:else}
			<p class="small muted">Know which colleges or clubs are sending someone? Add them so players know who’s watching.</p>
		{/each}
		{#if adding}
			<form class="stack sub" onsubmit={addScout}>
				<div class="grid">
					<label class="field">Name <input bind:value={s.name} required /></label>
					<label class="field">School or club <input bind:value={s.organization} placeholder="Stanford Women’s Soccer" /></label>
					<label class="field">Title <input bind:value={s.title} placeholder="Assistant coach" /></label>
					<label class="field">Email <input type="email" bind:value={s.email} /></label>
				</div>
				<label class="field">Notes <input bind:value={s.notes} placeholder="Looking at 2029 grads, center backs" /></label>
				{#if error}<div class="error-box">{error}</div>{/if}
				<div class="row"><button class="primary small">Add</button><button type="button" class="ghost small" onclick={() => (adding = false)}>Cancel</button></div>
			</form>
		{/if}
	</section>
{/if}

<style>
	.scout { padding: 6px 0; border-bottom: 1px solid var(--border); }
	.scout:last-of-type { border-bottom: none; }
	.avatar { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-2); font-weight: 700; flex: none; }
	.sub { background: var(--surface-2); padding: 12px; border-radius: var(--radius-sm); }
	.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
</style>
