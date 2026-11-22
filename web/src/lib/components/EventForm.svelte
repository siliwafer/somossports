<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { sport } from '#lib/sports.ts';
	import { eventTypeLabel } from '#lib/format.ts';
	import { untrack } from 'svelte';
	import { fromLocalInput, toLocalInput } from '#lib/format.ts';
	import type { EventType, TeamEvent, TeamSummary } from '#lib/types.ts';

	let {
		teams,
		initial = null,
		teamId = '',
		busy = false,
		onsubmit
	}: {
		teams: TeamSummary[];
		initial?: TeamEvent | null;
		teamId?: string;
		busy?: boolean;
		onsubmit: (teamId: string, body: Record<string, unknown>) => void;
	} = $props();

	const defaultStart = () => {
		const d = new Date(Date.now() + 86400_000);
		d.setHours(17, 0, 0, 0);
		return d.toISOString();
	};

	// The form edits its own copy; props only seed the initial values.
	let f = $state(untrack(() => ({
		teamId: initial?.teamId ?? (teamId || teams[0]?.id || ''),
		type: (initial?.type ?? 'practice') as EventType,
		title: initial?.title ?? '',
		opponent: initial?.opponent ?? '',
		homeAway: initial?.homeAway ?? 'home',
		start: toLocalInput(initial?.startsAt ?? defaultStart()),
		durationMin: initial ? Math.round((Date.parse(initial.endsAt) - Date.parse(initial.startsAt)) / 60000) : 90,
		arriveMin: initial?.arriveAt ? Math.round((Date.parse(initial.startsAt) - Date.parse(initial.arriveAt)) / 60000) : 15,
		locationName: initial?.locationName ?? '',
		address: initial?.address ?? '',
		notes: initial?.notes ?? ''
	})));

	function submit(e: SubmitEvent) {
		e.preventDefault();
		const startsAt = fromLocalInput(f.start)!;
		const s = Date.parse(startsAt);
		onsubmit(f.teamId, {
			type: f.type,
			title: f.title || null,
			opponent: f.type === 'game' ? f.opponent || null : null,
			homeAway: f.type === 'game' || f.type === 'tournament' ? f.homeAway : null,
			startsAt,
			endsAt: new Date(s + f.durationMin * 60000).toISOString(),
			arriveAt: f.arriveMin > 0 ? new Date(s - f.arriveMin * 60000).toISOString() : null,
			locationName: f.locationName || null,
			address: f.address || null,
			notes: f.notes || null
		});
	}
	/** The chosen team's sport, so a swim team schedules a "Meet" rather than a "Game". */
	const teamSport = $derived(teams.find((t) => t.id === f.teamId)?.sport ?? '');
</script>

<form class="card pad stack" onsubmit={submit}>
	{#if !initial}
		<label class="field">{tr("Team")}
			<select bind:value={f.teamId} required>{#each teams as t (t.id)}<option value={t.id}>{t.name}</option>{/each}</select>
		</label>
	{/if}
	<div class="segmented" role="radiogroup" aria-label={tr("Event type")}>
		{#each ['game', 'practice', 'tournament', 'expo', 'event'] as t}
			<button type="button" class:on={f.type === t} onclick={() => (f.type = t as EventType)}>{eventTypeLabel(t, teamSport)}</button>
		{/each}
	</div>
	{#if f.type === 'game'}
		<div class="grid-2">
			<label class="field">{sport(teamSport).solo ? tr("Opponent or meet name (optional)") : tr("Opponent")} <input bind:value={f.opponent} placeholder={tr("Eagles")} /></label>
			<label class="field">{tr("Home / away")}
				<select bind:value={f.homeAway}><option value="home">{tr("Home")}</option><option value="away">{tr("Away")}</option><option value="neutral">{tr("Neutral")}</option></select>
			</label>
		</div>
	{:else}
		<div class="grid-2">
			<label class="field">{tr("Title")} <input bind:value={f.title} placeholder={f.type === 'practice' ? tr("Optional, e.g. Scrimmage") : f.type === 'expo' ? tr("e.g. College ID Showcase") : tr("e.g. Spring Cup")} /></label>
			{#if f.type === 'tournament'}
				<label class="field">{tr("Home / away")}
					<select bind:value={f.homeAway}><option value="home">{tr("Home")}</option><option value="away">{tr("Away")}</option><option value="neutral">{tr("Neutral")}</option></select>
				</label>
			{/if}
		</div>
		{#if f.type === 'expo' || f.type === 'practice'}<p class="tiny faint">{tr("On the schedule only: never in standings or brackets. Add the scouts coming once it’s saved.")}</p>{/if}
	{/if}
	<div class="grid-2">
		<label class="field">{tr("Starts")} <input type="datetime-local" bind:value={f.start} required /></label>
		<label class="field">{tr("Length (minutes)")} <input type="number" min="15" step="15" bind:value={f.durationMin} /></label>
	</div>
	<label class="field">{tr("Arrive how early (minutes)")} <input type="number" min="0" step="5" bind:value={f.arriveMin} /></label>
	<div class="grid-2">
		<label class="field">{tr("Location")} <input bind:value={f.locationName} placeholder={tr("Bayside Park Field 3")} /></label>
		<label class="field">{tr("Address")} <input bind:value={f.address} placeholder={tr("Street, city")} /></label>
	</div>
	<label class="field">{tr("Notes for families")} <input bind:value={f.notes} placeholder={tr("White jersey, bring water")} /></label>
	<div class="row"><button class="primary" disabled={busy}>{initial ? tr("Save changes") : tr("Add to schedule")}</button>
		<span class="small muted">{(initial ? tr("Families are notified of what changed.") : tr("Families are notified."))}</span></div>
</form>
