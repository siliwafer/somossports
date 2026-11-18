<script lang="ts">
	import EventCard from '#lib/components/EventCard.svelte';
	import { dayKey, dayLabel, time } from '#lib/format.ts';
	import type { TeamEvent } from '#lib/types.ts';

	let { data } = $props();

	type Filter = { kind: 'all' } | { kind: 'player'; id: string } | { kind: 'team'; id: string } | { kind: 'mine' };
	let filter = $state<Filter>({ kind: 'all' });
	let view = $state<'agenda' | 'month'>('agenda');
	let monthOffset = $state(0);

	const players = $derived(data.household?.players ?? []);
	const staffTeams = $derived(data.teams.filter((t) => t.access === 'staff'));

	const filtered = $derived(
		data.events.filter((e: TeamEvent) => {
			if (filter.kind === 'player') { const id = filter.id; return e.players.some((p) => p.id === id); }
			if (filter.kind === 'team') return e.teamId === filter.id;
			if (filter.kind === 'mine') return data.mineIds.includes(e.id);
			return true;
		})
	);

	const days = $derived.by(() => {
		const map = new Map<string, TeamEvent[]>();
		for (const e of filtered) {
			const k = dayKey(e.startsAt);
			map.set(k, [...(map.get(k) ?? []), e]);
		}
		return [...map.entries()];
	});

	const needsReply = $derived(
		data.events.filter((e) => e.status === 'scheduled' && e.players.some((p) => p.canRsvp && !p.rsvp)).length
	);
	const conflicts = $derived(filtered.filter((e) => e.conflicts.length).length / 2);

	// Month grid
	const month = $derived.by(() => {
		const first = new Date();
		first.setDate(1);
		first.setMonth(first.getMonth() + monthOffset);
		first.setHours(0, 0, 0, 0);
		const start = new Date(first);
		start.setDate(1 - first.getDay());
		const cells = Array.from({ length: 42 }, (_, i) => {
			const d = new Date(start);
			d.setDate(start.getDate() + i);
			const k = dayKey(d.toISOString());
			return { date: d, key: k, inMonth: d.getMonth() === first.getMonth(), events: filtered.filter((e) => dayKey(e.startsAt) === k) };
		});
		return { label: first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), cells };
	});
	const todayKey = dayKey(new Date().toISOString());

	const isOn = (f: Filter) => JSON.stringify(f) === JSON.stringify(filter);
</script>

<svelte:head><title>Schedule · TeamLedger</title></svelte:head>

<div class="stack" style="gap:18px">
	<div class="row between wrap">
		<div>
			<h1>{data.household ? `${data.household.name.replace(/ family$/i, '')} family schedule` : 'Schedule'}</h1>
			<p class="muted small">
				{filtered.length} upcoming
				{#if needsReply} · <span class="bold" style="color:var(--warn)">{needsReply} need{needsReply === 1 ? 's' : ''} an RSVP</span>{/if}
				{#if conflicts >= 1} · <span class="bold" style="color:var(--warn)">{Math.ceil(conflicts)} overlap{conflicts > 1 ? 's' : ''}</span>{/if}
			</p>
		</div>
		<div class="row">
			<div class="segmented">
				<button class:on={view === 'agenda'} onclick={() => (view = 'agenda')}>Agenda</button>
				<button class:on={view === 'month'} onclick={() => (view = 'month')}>Month</button>
			</div>
			{#if staffTeams.length}<a class="btn btn-primary small" href="/events/new">+ Event</a>{/if}
		</div>
	</div>

	<div class="row wrap filters">
		<button class="chip" class:sel={isOn({ kind: 'all' })} onclick={() => (filter = { kind: 'all' })}>Everyone</button>
		{#each players as p (p.id)}
			<button class="chip" class:sel={isOn({ kind: 'player', id: p.id })} onclick={() => (filter = { kind: 'player', id: p.id })}>
				<span class="dot" style="background:{p.color}"></span>{p.firstName}
			</button>
		{/each}
		{#each staffTeams as t (t.id)}
			<button class="chip" class:sel={isOn({ kind: 'team', id: t.id })} onclick={() => (filter = { kind: 'team', id: t.id })}>
				<span class="dot" style="background:{t.color}"></span>{t.name}
			</button>
		{/each}
		<button class="chip" class:sel={isOn({ kind: 'mine' })} onclick={() => (filter = { kind: 'mine' })}>🚗 My days</button>
	</div>

	{#if !data.events.length}
		<div class="card empty stack" style="align-items:center">
			<p class="bold">Nothing on the schedule yet</p>
			{#if !players.length && data.user?.isGuardian}
				<p class="small">Start by adding your kids, then join their teams with the code from the coach.</p>
				<a class="btn btn-primary" href="/family">Add your kids</a>
			{:else}
				<p class="small">Join a team with an invite code, or create one if you coach.</p>
				<a class="btn btn-primary" href="/teams">Go to teams</a>
			{/if}
		</div>
	{:else if view === 'agenda'}
		{#each days as [key, events] (key)}
			<section class="stack" style="gap:8px">
				<h2 class="section-title" class:today={key === todayKey}>{dayLabel(events[0].startsAt)}</h2>
				{#each events as e (e.id)}
					<EventCard event={e} />
				{/each}
			</section>
		{:else}
			<div class="card empty">No events match this filter.</div>
		{/each}
	{:else}
		<div class="card month">
			<div class="row between pad" style="padding:12px 14px">
				<button class="small" onclick={() => monthOffset--} aria-label="Previous month">‹</button>
				<h2>{month.label}</h2>
				<button class="small" onclick={() => monthOffset++} aria-label="Next month">›</button>
			</div>
			<div class="grid">
				{#each ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as d}<div class="dow">{d}</div>{/each}
				{#each month.cells as c (c.key)}
					<div class="cell" class:out={!c.inMonth} class:today={c.key === todayKey}>
						<span class="num">{c.date.getDate()}</span>
						{#each c.events.slice(0, 3) as e (e.id)}
							<a href="/events/{e.id}" class="pill" class:cx={e.status === 'cancelled'} class:conflict={e.conflicts.length > 0}
								style="--c:{e.players[0]?.color ?? e.teamColor}" title={e.displayTitle}>
								{time(e.startsAt)} {e.players.map((p) => p.firstName).join(' & ') || e.teamName}
							</a>
						{/each}
						{#if c.events.length > 3}<span class="tiny faint">+{c.events.length - 3} more</span>{/if}
					</div>
				{/each}
			</div>
		</div>
	{/if}
</div>

<style>
	.filters .chip { cursor: pointer; }
	.filters .chip.sel { background: var(--brand-soft); color: var(--brand); border-color: var(--brand); }
	h2.today { color: var(--brand); }
	.month { overflow: hidden; }
	.grid { display: grid; grid-template-columns: repeat(7, 1fr); border-top: 1px solid var(--border); }
	.dow { font-size: 0.72rem; font-weight: 700; color: var(--muted); text-align: center; padding: 6px 0; border-bottom: 1px solid var(--border); }
	.cell { min-height: 96px; border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); padding: 4px; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
	.cell:nth-child(7n) { border-right: none; }
	.cell.out { background: var(--surface-2); opacity: 0.6; }
	.num { font-size: 0.75rem; font-weight: 600; color: var(--muted); }
	.cell.today .num { background: var(--brand); color: var(--brand-ink); border-radius: 999px; padding: 0 6px; align-self: flex-start; }
	.pill { font-size: 0.7rem; padding: 2px 5px; border-radius: 5px; background: color-mix(in srgb, var(--c) 16%, transparent); color: var(--text); border-left: 3px solid var(--c); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.pill:hover { text-decoration: none; filter: brightness(0.95); }
	.pill.cx { text-decoration: line-through; opacity: 0.6; }
	.pill.conflict { outline: 1px dashed var(--warn); }
	@media (max-width: 640px) { .cell { min-height: 64px; } .pill { font-size: 0; height: 6px; padding: 0; } }
</style>
