<script lang="ts">
	import type { TeamEvent } from '#lib/types.ts';
	import { time, typeIcon } from '#lib/format.ts';
	import RsvpButtons from './RsvpButtons.svelte';

	let { event, compact = false }: { event: TeamEvent; compact?: boolean } = $props();
	const stripe = $derived(event.players.length ? event.players.map((p) => p.color) : [event.teamColor]);
</script>

<a class="card ev" class:cancelled={event.status === 'cancelled'} href="/events/{event.id}">
	<div class="stripe" style="background: linear-gradient({stripe.length > 1 ? stripe.join(', ') : `${stripe[0]}, ${stripe[0]}`})"></div>
	<div class="time">
		<span class="bold">{time(event.startsAt)}</span>
		{#if event.arriveAt}<span class="tiny faint">arrive {time(event.arriveAt)}</span>{/if}
	</div>
	<div class="body">
		<div class="row wrap" style="gap:6px">
			<span aria-hidden="true">{typeIcon[event.type]}</span>
			<span class="title">{event.displayTitle}</span>
			{#if event.status === 'cancelled'}<span class="badge danger">Cancelled</span>{/if}
			{#if event.conflicts.length}<span class="badge warn" title={event.conflicts.map((c) => c.displayTitle).join('\n')}>⚠ Overlaps {event.conflicts.length}</span>{/if}
		</div>
		<div class="small muted ellipsis">
			{event.locationName ?? event.address ?? 'Location TBD'}{event.players.length ? ` · ${event.teamName}` : ''}
		</div>
		{#if event.notes && !compact}<div class="small note">📝 {event.notes}</div>{/if}
		{#if event.drivers.length && !compact}<div class="small muted">🚗 {event.drivers.join(', ')} driving</div>{/if}
		{#if !compact && event.status === 'scheduled'}
			{#each event.players as p (p.id)}
				<RsvpButtons eventId={event.id} player={p} />
			{/each}
		{/if}
	</div>
</a>

<style>
	.ev { display: grid; grid-template-columns: 5px 76px 1fr; overflow: hidden; color: var(--text); }
	.ev:hover { text-decoration: none; border-color: color-mix(in srgb, var(--brand) 40%, var(--border)); }
	.stripe { width: 5px; }
	.time { display: flex; flex-direction: column; padding: 12px 0 12px 12px; }
	.body { padding: 12px 14px 12px 6px; display: flex; flex-direction: column; gap: 5px; min-width: 0; }
	.title { font-weight: 650; }
	.note { color: var(--text); }
	.cancelled .title { text-decoration: line-through; color: var(--muted); }
	@media (max-width: 520px) { .ev { grid-template-columns: 5px 64px 1fr; } }
</style>
