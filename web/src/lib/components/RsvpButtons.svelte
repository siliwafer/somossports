<script lang="ts">
	import { api, errorText } from '#lib/client/api.ts';
	import type { EventPlayer, RsvpStatus } from '#lib/types.ts';

	let { eventId, player, onchange }: { eventId: string; player: EventPlayer; onchange?: (s: RsvpStatus) => void } = $props();
	let status = $state<RsvpStatus | null>(null);
	let busy = $state(false);
	$effect(() => {
		status = player.rsvp;
	});

	async function set(s: RsvpStatus) {
		if (!player.canRsvp || busy) return;
		const prev = status;
		status = s; // optimistic
		busy = true;
		try {
			await api.put(`/events/${eventId}/rsvps/${player.id}`, { status: s });
			onchange?.(s);
		} catch (e) {
			status = prev;
			alert(errorText(e));
		} finally {
			busy = false;
		}
	}

	const opts: { s: RsvpStatus; label: string }[] = [
		{ s: 'yes', label: 'Going' },
		{ s: 'maybe', label: 'Maybe' },
		{ s: 'no', label: "Can't go" }
	];
</script>

<div class="rsvp" role="group" aria-label="RSVP for {player.firstName}">
	<span class="who"><span class="dot" style="background:{player.color}"></span>{player.firstName}</span>
	{#if player.canRsvp}
		{#each opts as o (o.s)}
			<button type="button" class="small {o.s}" class:on={status === o.s} aria-pressed={status === o.s} onclick={(e) => { e.preventDefault(); e.stopPropagation(); set(o.s); }}>
				{o.label}
			</button>
		{/each}
	{:else}
		<span class="small muted">{status === 'yes' ? 'Going' : status === 'no' ? "Can't go" : status === 'maybe' ? 'Maybe' : 'No reply yet'}</span>
	{/if}
</div>

<style>
	.rsvp { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
	.who { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; font-size: 0.85rem; min-width: 64px; }
	button { padding: 3px 10px; font-size: 0.8rem; font-weight: 600; }
	button.yes.on { background: var(--ok-soft); color: var(--ok); border-color: var(--ok); }
	button.maybe.on { background: var(--warn-soft); color: var(--warn); border-color: var(--warn); }
	button.no.on { background: var(--danger-soft); color: var(--danger); border-color: var(--danger); }
</style>
