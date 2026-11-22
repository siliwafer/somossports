<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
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
		{ s: 'yes', label: tr("Going") },
		{ s: 'maybe', label: tr("Maybe") },
		{ s: 'no', label: tr("Can't go") }
	];
</script>

<div class="rsvp" role="group" aria-label={tr("RSVP for {0}", [player.firstName])}>
	<span class="who"><span class="dot" style="background:{player.color}"></span>{player.firstName}</span>
	{#if player.canRsvp}
		<span class="opts">
			{#each opts as o (o.s)}
				<button type="button" class="{o.s}" class:on={status === o.s} aria-pressed={status === o.s} onclick={(e) => { e.preventDefault(); e.stopPropagation(); set(o.s); }}>
					{tr(o.label)}
				</button>
			{/each}
		</span>
		{#if !status}<span class="ask">{tr("Reply")}</span>{/if}
	{:else}
		<span class="small muted">{status === 'yes' ? tr("Going") : status === 'no' ? tr("Can't go") : status === 'maybe' ? tr("Maybe") : tr("No reply yet")}</span>
	{/if}
</div>

<style>
	.rsvp { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
	.who { display: inline-flex; align-items: center; gap: 7px; font-weight: 650; font-size: 0.88rem; min-width: 68px; }
	.opts { display: inline-flex; border: 1.5px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; }
	button { border: none; border-radius: 0; padding: 5px 10px; font-size: 0.85rem; color: var(--muted); background: var(--surface); }
	button + button { border-left: 1.5px solid var(--border); }
	button:hover { color: var(--text); }
	button.yes.on { background: var(--ok); color: var(--surface); }
	button.maybe.on { background: var(--warn); color: var(--surface); }
	button.no.on { background: var(--danger); color: var(--surface); }
	.ask { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .8rem; color: var(--accent); }
</style>
