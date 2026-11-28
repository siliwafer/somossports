<script lang="ts">
	import { tr, dateLocale, familyName } from '#lib/i18n/index.svelte.ts';
	import EventCard from '#lib/components/EventCard.svelte';
	import { dayKey, dayParts, time } from '#lib/format.ts';
	import Icon from '#lib/components/Icon.svelte';
	import OrgSchedule from '#lib/components/OrgSchedule.svelte';
	import { mode } from '#lib/client/mode.svelte.ts';
	import type { TeamEvent } from '#lib/types.ts';
	import Landing from '#lib/components/Landing.svelte';

	let { data } = $props();
	const org = $derived(data.roles?.orgs.find((o) => o.id === mode.orgId) ?? null);

	type Filter = { kind: 'all' } | { kind: 'player'; id: string } | { kind: 'team'; id: string } | { kind: 'mine' };
	let filter = $state<Filter>({ kind: 'all' });
	let where = $state<'any' | 'home' | 'away' | 'travel'>('any');
	let view = $state<'agenda' | 'month'>('agenda');
	let monthOffset = $state(0);

	const players = $derived(data.household?.players ?? []);
	const staffTeams = $derived(data.teams.filter((t) => t.access === 'staff'));

	const filtered = $derived(
		data.events.filter((e: TeamEvent) => {
			if (where === 'home' && e.homeAway !== 'home') return false;
			if (where === 'away' && e.homeAway !== 'away' && !e.travel) return false;
			if (where === 'travel' && !e.travel) return false;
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
		return { label: first.toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' }), cells };
	});
	const todayKey = dayKey(new Date().toISOString());

	const hasHome = $derived(!!data.roles?.homeAddress || data.events.some((e) => e.driveMinutes != null));
	const isOn = (f: Filter) => JSON.stringify(f) === JSON.stringify(filter);
</script>

<svelte:head>{#if !data.landing}<title>{tr("Schedule · Somos Sports")}</title>{/if}</svelte:head>

{#if data.landing}
	<Landing />
{:else}

{#if org}
	<OrgSchedule orgId={org.id} orgName={org.name} />
{:else}
<div class="stack" style="gap:20px">
	<div class="page-head">
		<div class="stack" style="gap:8px">
			<span class="kicker">{data.household ? familyName(data.household.name) : tr("Upcoming")}</span>
			<h1>{tr("Schedule")}</h1>
		</div>
		<div class="row">
			<a class="icon-btn" href="/search" aria-label={tr("Search the schedule")} title={tr("Search the schedule")}><Icon name="search" size={20} /></a>
			<div class="segmented">
				<button class:on={view === 'agenda'} onclick={() => (view = 'agenda')}>{tr("Agenda")}</button>
				<button class:on={view === 'month'} onclick={() => (view = 'month')}>{tr("Month")}</button>
			</div>
			<!-- Anyone who can schedule for a team: its coaches and managers, and club directors and schedulers. -->
			{#if data.teams.some((t) => t.canManage)}<a class="btn btn-primary small" href="/events/new"><Icon name="plus" size={16} /> {tr("Event")}</a>{/if}
		</div>
	</div>

	<div class="tally">
		<div><span class="display-num">{filtered.length}</span><span>{tr("Upcoming")}</span></div>
		<div class:hot={needsReply > 0}><span class="display-num">{needsReply}</span><span>{tr("Needs a reply")}</span></div>
		<div class:hot={conflicts >= 1}><span class="display-num">{Math.ceil(conflicts)}</span><span>{(Math.ceil(conflicts) === 1 ? tr("Overlap") : tr("Overlaps"))}</span></div>
	</div>

	<div class="row wrap filters">
		<button class="chip" class:sel={isOn({ kind: 'all' })} onclick={() => (filter = { kind: 'all' })}>{tr("Everyone")}</button>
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
		<button class="chip" class:sel={isOn({ kind: 'mine' })} onclick={() => (filter = { kind: 'mine' })}><Icon name="car" size={16} /> {tr("My days")}</button>
	</div>
	<div class="row wrap filters" aria-label={tr("Where")}>
		{#each [['any', 'All'], ['home', 'Home'], ['away', 'Away'], ['travel', 'Travel']] as [k, label] (k)}
			<button class="chip" class:sel={where === k} onclick={() => (where = k as typeof where)}>{tr(label)}</button>
		{/each}
		{#if where === 'travel' && !hasHome}<a class="small" href="/settings">{tr("Add your home address")}</a><span class="small faint">{tr("to spot games over 3 hours away")}</span>{/if}
	</div>

	{#if !data.events.length}
		<div class="card empty stack" style="align-items:center">
			<p class="bold">{tr("Nothing on the schedule yet")}</p>
			{#if !players.length && data.user?.isGuardian}
				<p class="small">{tr("Start by adding your kids, then join their teams with the code from the coach.")}</p>
				<a class="btn btn-primary" href="/family">{tr("Add your kids")}</a>
			{:else}
				<p class="small">{tr("Join a team with an invite code, or create one if you coach.")}</p>
				<a class="btn btn-primary" href="/teams">{tr("Go to teams")}</a>
			{/if}
		</div>
	{:else if view === 'agenda'}
		{#each days as [key, events] (key)}
			{@const d = dayParts(events[0].startsAt)}
			<section class="stack" style="gap:10px">
				<h2 class="day" class:today={key === todayKey}>
					<span class="wd">{d.rel ?? d.weekday}</span>
					<span class="dt">{d.rel ? `${d.weekday} ${d.date}` : d.date}</span>
				</h2>
				{#each events as e (e.id)}
					<EventCard event={e} />
				{/each}
			</section>
		{:else}
			<div class="card empty">{tr("No events match this filter.")}</div>
		{/each}
	{:else}
		<div class="card month">
			<div class="row between pad" style="padding:12px 14px">
				<button class="small" onclick={() => monthOffset--} aria-label={tr("Previous month")}>‹</button>
				<h2>{tr(month.label)}</h2>
				<button class="small" onclick={() => monthOffset++} aria-label={tr("Next month")}>›</button>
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
						{#if c.events.length > 3}<span class="tiny faint">{tr("+{0} more", [c.events.length - 3])}</span>{/if}
					</div>
				{/each}
			</div>
		</div>
	{/if}
</div>

{/if}
{/if}
<style>
	.tally { display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); }
	.tally > div { display: flex; align-items: baseline; gap: 10px; padding: 11px 16px; }
	.tally > div + div { border-left: 1px solid var(--border); }
	.tally .display-num { font-size: 2.3rem; }
	.tally span:last-child { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .07em; color: var(--muted); font-size: .95rem; }
	.tally .hot .display-num { color: var(--accent); }
	@media (max-width: 560px) {
		.tally > div { flex-direction: column; gap: 2px; padding: 9px 12px; }
		.tally .display-num { font-size: 1.9rem; }
		.tally span:last-child { font-size: .8rem; }
	}
	.filters .chip { cursor: pointer; }
	.filters .chip:hover { border-color: var(--rule); background: var(--surface); }
	.filters .chip.sel { background: var(--primary); color: var(--primary-ink); border-color: var(--primary); }
	.day { display: flex; align-items: baseline; gap: 10px; margin-top: 10px; font-size: 1.6rem; }
	.day::after { content: ''; flex: 1; height: 1.5px; background: var(--rule); align-self: center; margin-top: -4px; }
	.day .dt { color: var(--muted); font-size: 1.15rem; letter-spacing: .04em; }
	.day.today .wd { color: var(--accent); }
	.month { overflow: hidden; }
	.grid { display: grid; grid-template-columns: repeat(7, 1fr); border-top: 1px solid var(--border); }
	.dow { font-family: var(--display); text-transform: uppercase; letter-spacing: .08em; font-size: 0.9rem; font-weight: 700; color: var(--muted); text-align: center; padding: 6px 0; border-bottom: 1px solid var(--border); }
	.cell { min-height: 96px; border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); padding: 4px; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
	.cell:nth-child(7n) { border-right: none; }
	.cell.out { background: repeating-linear-gradient(135deg, transparent 0 6px, var(--surface-2) 6px 7px); }
	.cell.out .num { opacity: .45; }
	.num { font-family: var(--display); font-size: 1.05rem; font-weight: 700; color: var(--muted); line-height: 1; padding-top: 3px; }
	.cell.today .num { background: var(--accent); color: var(--accent-ink); border-radius: 3px; padding: 2px 5px; align-self: flex-start; }
	.pill { font-size: 0.72rem; font-weight: 600; padding: 2px 5px; border-radius: 2px; background: color-mix(in srgb, var(--c) 16%, transparent); color: var(--text); border-left: 3px solid var(--c); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.pill:hover { text-decoration: none; filter: brightness(0.95); }
	.pill.cx { text-decoration: line-through; opacity: 0.6; }
	.pill.conflict { outline: 1px dashed var(--warn); }
	@media (max-width: 640px) { .cell { min-height: 64px; } .pill { font-size: 0; height: 6px; padding: 0; } }
</style>
