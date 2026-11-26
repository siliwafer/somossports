<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import type { TeamEvent } from '#lib/types.ts';
	import { time, timeParts, eventTypeLabel } from '#lib/format.ts';
	import RsvpButtons from './RsvpButtons.svelte';
	import Icon from './Icon.svelte';

	let { event, compact = false }: { event: TeamEvent; compact?: boolean } = $props();
	const colors = $derived(event.players.length ? event.players.map((p) => p.color) : [event.teamColor]);
	// One solid band per kid, so a shared event reads as "both of them".
	const stripe = $derived(colors.map((c, i) => `${c} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`).join(', '));
	const t = $derived(timeParts(event.startsAt));
</script>

<a class="ev" class:cancelled={event.status === 'cancelled'} href="/events/{event.id}">
	<div class="stub" style="--stripe: linear-gradient({stripe})">
		<span class="clock display-num">{t.clock}</span>
		{#if t.period}<span class="period">{t.period}</span>{/if}
		{#if event.arriveAt}<span class="arrive">{tr("Arrive {0}", [time(event.arriveAt)])}</span>{/if}
	</div>
	<div class="body">
		<div class="row wrap" style="gap:6px">
			<span class="type type-{event.type}">{eventTypeLabel(event.type, event.sport)}</span>
			{#if event.homeAway === 'home' || event.homeAway === 'away'}<span class="ha">{tr(event.homeAway === 'home' ? 'Home' : 'Away')}</span>{/if}
			{#if event.travel}<span class="badge brand" title={event.driveMinutes ? tr("About {0} hours by car", [Math.round(event.driveMinutes / 60)]) : tr("Trip posted")}>{(event.tripId ? tr("Travel · trip posted") : tr("Travel"))}</span>{/if}
			{#if event.status === 'cancelled'}<span class="badge danger">{tr("Cancelled")}</span>{/if}
			{#if event.conflicts.length}<span class="badge warn" title={event.conflicts.map((c) => c.displayTitle).join('\n')}><Icon name="alert" size={13} /> {tr("Overlaps {0}", [event.conflicts.length])}</span>{/if}
		</div>
		<span class="title">{event.displayTitle}</span>
		<div class="small muted ellipsis">
			{event.locationName ?? event.address ?? tr("Location TBD")}{event.players.length ? ` · ${event.teamName}` : ''}
		</div>
		{#if event.notes && !compact}<div class="small note"><Icon name="note" size={15} /> {event.notes}</div>{/if}
		{#if event.drivers.length && !compact}<div class="small muted"><Icon name="car" size={15} /> {tr("{0} driving", [event.drivers.join(', ')])}</div>{/if}
		{#if !compact && event.status === 'scheduled' && event.players.length && Date.parse(event.startsAt) > Date.now()}
			<div class="rsvps">
				{#each event.players as p (p.id)}
					<RsvpButtons eventId={event.id} player={p} />
				{/each}
			</div>
		{/if}
	</div>
</a>

<style>
	.ha { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .78rem; color: var(--muted); }
	.ev {
		position: relative;
		display: grid; grid-template-columns: 96px 1fr;
		background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
		color: var(--text);
		transition: border-color .12s, transform .12s;
	}
	.ev:hover { text-decoration: none; border-color: var(--rule); }

	/* Ticket stub: kid colours down the edge, the kick-off time big, perforation on the right. */
	.stub {
		position: relative;
		display: flex; flex-direction: column; align-items: flex-start;
		padding: 14px 10px 12px 18px;
		border-right: 2px dashed var(--border);
	}
	.stub::before { content: ''; position: absolute; left: -1px; top: -1px; bottom: -1px; width: 7px; background: var(--stripe); border-radius: var(--radius) 0 0 var(--radius); }
	/* Notches where the perforation meets the edges. */
	.stub::after {
		content: ''; position: absolute; right: -8px; top: -8px; width: 14px; height: 14px; border-radius: 50%;
		background: var(--bg); border: 1px solid var(--border); clip-path: inset(50% 0 0 0);
	}
	.ev::after {
		content: ''; position: absolute; left: 88px; bottom: -8px; width: 14px; height: 14px; border-radius: 50%;
		background: var(--bg); border: 1px solid var(--border); clip-path: inset(0 0 50% 0);
	}
	.clock { font-size: 2.1rem; letter-spacing: -0.01em; padding-top: 3px; }
	.period { font-family: var(--display); font-weight: 700; font-size: .95rem; letter-spacing: .08em; color: var(--muted); margin-top: 1px; }
	.arrive { font-size: .72rem; color: var(--faint); margin-top: 8px; line-height: 1.2; }

	.body { padding: 13px 16px 14px; display: flex; flex-direction: column; gap: 5px; min-width: 0; }
	.type {
		font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .1em;
		font-size: .85rem; line-height: 1; padding: 3px 0 0; color: var(--muted);
	}
	.type-game, .type-tournament { color: var(--accent); }
	.title { font-weight: 680; font-size: 1.05rem; line-height: 1.25; }
	.note { color: var(--text); display: flex; gap: 6px; align-items: baseline; }
	.rsvps { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--border); }
	.cancelled .title { text-decoration: line-through; color: var(--muted); }
	.cancelled .clock { color: var(--faint); text-decoration: line-through; text-decoration-thickness: 2px; }
	@media (max-width: 520px) {
		.ev { grid-template-columns: 78px 1fr; }
		.ev::after { left: 70px; }
		.stub { padding-left: 15px; }
		.clock { font-size: 1.75rem; }
	}
</style>
