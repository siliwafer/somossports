<script lang="ts">
	import { tr, dateLocale, trv } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import { time, timeParts, eventTypeLabel, duration, LONG_DRIVE_MINUTES } from '#lib/format.ts';
	import { sport } from '#lib/sports.ts';
	import { api, errorText } from '#lib/client/api.ts';
	import { money } from '#lib/money.ts';
	import { mode } from '#lib/client/mode.svelte.ts';
	import OrgToday from '#lib/components/OrgToday.svelte';
	import type { DriveTime, NeedsAnswer, TodayEvent, RsvpStatus } from '#lib/types.ts';

	let { data } = $props();
	const t = $derived(data.today);
	const orgMode = $derived(data.roles?.orgs.some((o) => o.id === mode.orgId) ? mode.orgId : '');

	// One kid at a time, or everyone.
	let kid = $state('');
	const forKid = <T extends { playerId?: string | null }>(x: T) => !kid || !x.playerId || x.playerId === kid;
	const needs = $derived(t.needs.filter(forKid));
	const events = $derived(t.events.filter((e) => !kid || e.players.some((p) => p.id === kid)));
	let error = $state('');
	let answered = $state<Record<string, string>>({});

	async function rsvp(n: NeedsAnswer, status: 'yes' | 'no' | 'maybe') {
		error = '';
		try {
			await api.put(`/events/${n.eventId}/rsvps/${n.playerId}`, { status });
			answered[n.id] = status;
		} catch (e) {
			error = errorText(e);
		}
	}
	async function pay(n: NeedsAnswer) {
		try {
			const { url } = await api.post<{ url: string }>(`/payments/${n.id}/checkout`);
			location.href = url;
		} catch (e) {
			error = errorText(e);
		}
	}

	// Setup checklist until it's done or dismissed.
	let hideSetup = $state(false);
	$effect(() => {
		try {
			hideSetup = localStorage.getItem('tl.hideSetup') === '1';
		} catch {}
	});
	const setup = $derived(data.roles?.setup ?? []);
	const setupLeft = $derived(setup.filter((s) => !s.done).length);
	function dismissSetup() {
		hideSetup = true;
		try {
			localStorage.setItem('tl.hideSetup', '1');
		} catch {}
	}

	// Drive times: from this device's location (asked for only when you tap), else your saved home.
	let drives = $state<Record<string, DriveTime | null>>({});
	let locating = $state(false);
	async function driveTimes() {
		locating = true;
		const upcoming = t.events.filter((e) => e.status === 'scheduled' && Date.parse(e.startsAt) > Date.now() && (e.address || e.locationName));
		const pos = await new Promise<GeolocationPosition | null>((done) =>
			navigator.geolocation ? navigator.geolocation.getCurrentPosition(done, () => done(null), { timeout: 10_000, maximumAge: 300_000 }) : done(null)
		);
		const q = pos ? `?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}` : '';
		for (const e of upcoming) {
			try {
				drives[e.id] = await api.get<DriveTime | null>(`/events/${e.id}/drive${q}`);
			} catch {
				drives[e.id] = null;
			}
		}
		locating = false;
	}
	const NEED_ICON: Record<NeedsAnswer['kind'], IconName> = {
		rsvp: 'schedule', payment: 'money', form: 'note', sub_offer: 'hand', join_request: 'teams', ref_request: 'whistle', registration: 'trophy', free_agent: 'trophy', report: 'shield', family_link: 'link', families: 'link'
	};
	const now = () => Date.now();
	const happening = (e: { startsAt: string; endsAt: string }) => now() >= Date.parse(e.startsAt) && now() <= Date.parse(e.endsAt);

	// Next up is the first game or practice still to come (or on now); the rest of the day follows.
	const live = (e: TodayEvent) => e.status !== 'cancelled' && Date.parse(e.endsAt) > now();
	const next = $derived(events.find(live) ?? null);
	const later = $derived(events.filter((e) => e !== next && Date.parse(e.endsAt) > now()));
	const earlier = $derived(events.filter((e) => e !== next && Date.parse(e.endsAt) <= now()));

	/** "SOFIA · PRACTICE": whose it is and what it is, in that kid's colour. */
	function tagOf(e: TodayEvent) {
		const ps = e.players.filter((p) => !kid || p.id === kid);
		const who = ps.map((p) => p.firstName).join(' & ');
		return { text: [who, eventTypeLabel(e.type, e.sport)].filter(Boolean).join(' · '), color: ps[0]?.color ?? e.teamColor };
	}

	// RSVP right from the card: one kid answers here, several go to the event.
	let rsvps = $state<Record<string, RsvpStatus>>({});
	let choosing = $state('');
	const rsvpable = (e: TodayEvent) => e.players.filter((p) => p.canRsvp && (!kid || p.id === kid));
	const answerOf = (e: TodayEvent) => {
		const ps = rsvpable(e);
		return ps.length === 1 ? (rsvps[`${e.id}:${ps[0].id}`] ?? ps[0].rsvp) : null;
	};
	async function answer(e: TodayEvent, status: RsvpStatus) {
		const p = rsvpable(e)[0];
		error = '';
		try {
			await api.put(`/events/${e.id}/rsvps/${p.id}`, { status });
			rsvps[`${e.id}:${p.id}`] = status;
			choosing = '';
		} catch (err) {
			error = errorText(err);
		}
	}
	const RSVP_LABEL = { yes: 'Going', no: 'Can’t go', maybe: 'Maybe' } as const;

	// What needs you opens from the inbox in the corner (and straight away from a link to #needs).
	let showNeeds = $state(false);
	onMount(() => {
		if (location.hash === '#needs') showNeeds = true;
	});

	// Live streams start and stop; keep the page current.
	onMount(() => {
		const timer = setInterval(() => invalidateAll(), 30_000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head><title>{tr("Today · Somos Sports")}</title></svelte:head>

{#if orgMode}
	<OrgToday orgId={orgMode} />
{:else}
<div class="today">
	<header class="page-head">
		<div>
			<span class="kicker">{new Date().toLocaleDateString(dateLocale(), { weekday: 'short' })} · {new Date().toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })}</span>
			<h1>{tr("Today")}</h1>
		</div>
		<div class="actions">
			<button class="icon-btn" class:on={showNeeds} onclick={() => (showNeeds = !showNeeds)} aria-expanded={showNeeds} aria-label={tr("Needs you")}>
				<Icon name="inbox" size={22} />{#if needs.length}<span class="count-dot">{needs.length}</span>{/if}
			</button>
		</div>
	</header>

	{#if t.kids.length > 1}
		<div class="kids" role="group" aria-label={tr("Show one player")}>
			<button class="chip" class:on={!kid} onclick={() => (kid = '')}>{tr("Everyone")}</button>
			{#each t.kids as k (k.id)}
				<button class="chip" class:on={kid === k.id} onclick={() => (kid = kid === k.id ? '' : k.id)} style="--k:{k.color}"><span class="swatch"></span>{k.firstName}</button>
			{/each}
		</div>
	{/if}
	{#if error}<div class="error-box">{error}</div>{/if}

	{#if showNeeds}
		<section class="stack" id="needs">
			<div class="section-title">{tr("Needs you")} <span class="n">{needs.length || ''}</span></div>
			{#if needs.length}
				<div class="card rows">
					{#each needs as n (n.id)}
						<div class="need row wrap">
							<span class="tile" style={n.color ? `--k:${n.color}` : ''} class:kid={!!n.color}><Icon name={NEED_ICON[n.kind]} size={18} /></span>
							<a class="grow" href={n.href}>
								<span class="bold">{n.kind === 'rsvp' ? n.detail : n.title}</span><br />
								<span class="small muted">{n.kind === 'rsvp' ? `${n.title} · ${new Date(n.startsAt!).toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric' })} ${time(n.startsAt!)}` : n.detail}{n.kind !== 'rsvp' && n.startsAt ? ` · ${n.kind === 'payment' ? 'due ' : ''}${new Date(n.startsAt).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })}` : ''}</span>
							</a>
							{#if n.kind === 'rsvp'}
								{#if answered[n.id]}
									<span class="badge {answered[n.id] === 'yes' ? 'ok' : ''}">{answered[n.id] === 'yes' ? tr("Going") : answered[n.id] === 'no' ? tr("Can’t go") : tr("Maybe")}</span>
								{:else}
									<span class="row" style="gap:6px">
										<button class="small primary" onclick={() => rsvp(n, 'yes')}>{tr("Going")}</button>
										<button class="small" onclick={() => rsvp(n, 'no')}>{tr("Can’t")}</button>
										<button class="small ghost" onclick={() => rsvp(n, 'maybe')}>{tr("Maybe")}</button>
									</span>
								{/if}
							{:else if n.kind === 'payment'}
								<button class="small primary" onclick={() => pay(n)}>{tr("Pay {0}", [money(n.amountCents ?? 0)])}</button>
							{:else}
								<a class="btn small outline" href={n.href}>{tr("Open")}</a>
							{/if}
						</div>
					{/each}
				</div>
			{:else}
				<div class="card empty small">{tr("You're all caught up")}</div>
			{/if}
		</section>
	{/if}

	{#if setupLeft && !hideSetup}
		<section class="card pad stack setup">
			<div class="row between"><h2>{tr("Getting started")}</h2><button class="small ghost" onclick={dismissSetup}>{tr("Hide")}</button></div>
			{#each setup as s (s.id)}
				<a class="row step" href={s.href} class:done={s.done}><span class="box">{#if s.done}<Icon name="check" size={14} />{/if}</span><span class="grow"><span class="bold">{s.title}</span> <span class="small muted">{s.detail}</span></span></a>
			{/each}
		</section>
	{/if}

	{#if t.scanEvents?.length}
		<section class="stack">
			<div class="section-title">{tr("Scanning tickets")}</div>
			{#each t.scanEvents as s (s.id)}
				<a class="card row item" href="/ticket-events/{s.id}/scan">
					<span class="tile"><Icon name="ticket" size={20} /></span>
					<span class="grow">
						<span class="tag">{s.orgName}</span><br />
						<span class="bold">{s.title}</span><br />
						<span class="small muted">{time(s.startsAt)} · {s.venueName} · {tr("{0} of {1} in", [s.checkedIn, s.sold])}{s.parkingSold ? ` · ${tr("{0} of {1} cars", [s.parkingIn, s.parkingSold])}` : ''}</span>
					</span>
					<span class="btn btn-primary small">{tr("Scan")}</span>
				</a>
			{/each}
		</section>
	{/if}

	{#if t.liveNow.length}
		<section class="stack">
			<div class="section-title"><span class="dot-live"></span> {tr("Live now")}</div>
			{#each t.liveNow as s (s.streamId)}
				<a class="card row item" href="/events/{s.eventId}/video">
					<span class="tile live-tile"><Icon name="live" size={20} /></span>
					<span class="grow"><span class="bold">{s.title}</span><br /><span class="small muted">{tr("{0} is streaming · since {1}", [s.startedBy ?? tr("Someone"), time(s.startedAt)])}</span></span>
					<span class="btn btn-primary small">{tr("Watch")}</span>
				</a>
			{/each}
		</section>
	{/if}

	{#snippet timeTile(e: TodayEvent)}
		{@const tp = timeParts(e.startsAt)}
		<a class="clock" href="/events/{e.id}" aria-label={e.displayTitle}><span class="display-num">{tp.clock}</span>{#if tp.period}<span class="ampm">{tp.period}</span>{/if}</a>
	{/snippet}

	{#snippet rsvpChoice(e: TodayEvent)}
		<div class="choice" role="group" aria-label={tr("RSVP")}>
			<button class="small primary" onclick={() => answer(e, 'yes')}>{tr("Going")}</button>
			<button class="small" onclick={() => answer(e, 'no')}>{tr("Can’t")}</button>
			<button class="small" onclick={() => answer(e, 'maybe')}>{tr("Maybe")}</button>
		</div>
	{/snippet}

	{#snippet extras(e: TodayEvent)}
		{#if e.score}
			<span class="scoreline" class:live={e.score.status === 'live'}>{e.score.status === 'live' ? tr("● Live") : tr("Final")} · {e.teamName.split(' ').slice(0, 2).join(' ')} {e.score.us}, {e.opponent ?? tr("Opponent")} {e.score.them}{e.score.period && e.score.status === 'live' ? ` · ${tr(e.score.period)}` : ''}</span>
		{/if}
		{#if drives[e.id]}
			{@const d = drives[e.id]!}
			<span class="leave" class:soon={d.minutes <= LONG_DRIVE_MINUTES && Date.parse(d.leaveAt) - Date.now() < 15 * 60_000}>
				<Icon name="car" size={15} /> {d.minutes > LONG_DRIVE_MINUTES ? '' : `${Date.parse(d.leaveAt) <= Date.now() ? tr("Leave now") : tr("Leave by {0}", [time(d.leaveAt)])} · `}{d.source === 'traffic' ? tr("{0} with traffic", [duration(d.minutes)]) : tr("{0} drive", [duration(d.minutes)])}{d.from === 'home' ? tr(" from home") : ''}
				{#if e.mapsUrl}<a href={e.mapsUrl} target="_blank" rel="noopener">{tr("Directions")}</a>{/if}
			</span>
		{:else if drives[e.id] === null}
			<span class="small faint">{tr("Couldn’t work out the drive. Allow location, or add your home address in Settings.")}</span>
		{/if}
		{#if e.liveStreams || e.canGoLive || e.recordings}
			<div class="row wrap links">
				{#if e.liveStreams}<a class="btn btn-primary small" href="/events/{e.id}/video"><Icon name="live" size={16} /> {tr("Watch live ({0})", [e.liveStreams])}</a>{/if}
				{#if e.canGoLive}<a class="btn small" href="/events/{e.id}/video?golive=1"><Icon name="video" size={16} /> {tr("Go live")}</a>{/if}
				{#if e.recordings}<a class="btn small" href="/events/{e.id}/video"><Icon name="video" size={16} /> {tr("Game video ({0})", [e.recordings])}</a>{/if}
			</div>
		{/if}
	{/snippet}

	{#if next}
		{@const tag = tagOf(next)}
		{@const ans = answerOf(next)}
		<article class="card stripes hero-card">
			<div class="tags">
				<span class="tag solid">{happening(next) ? tr("On now") : tr("Next up")}</span>
				<span class="tag" style="--k:{tag.color}">{tag.text}</span>
				{#if next.asSub}<span class="tag plain">{tr("Subbing")}</span>{/if}
			</div>
			<div class="row main">
				{@render timeTile(next)}
				<a class="grow what" href="/events/{next.id}">
					<span class="title">{next.displayTitle}</span>
					<span class="where">{next.locationName ?? tr("Location TBD")}{next.arriveAt ? ` · ${tr("arrive {0}", [time(next.arriveAt)])}` : ''}</span>
				</a>
			</div>
			{#if choosing === next.id}
				{@render rsvpChoice(next)}
			{:else}
				<div class="buttons">
					{#if rsvpable(next).length > 1}
						<a class="btn btn-primary" href="/events/{next.id}">{tr("RSVP")}</a>
					{:else if ans}
						<button class="answered {ans}" onclick={() => (choosing = next.id)}><Icon name={ans === 'yes' ? 'check' : ans === 'no' ? 'x' : 'clock'} size={18} /> {tr(RSVP_LABEL[ans])}</button>
					{:else if rsvpable(next).length}
						<button class="primary" onclick={() => (choosing = next.id)}>{tr("RSVP")}</button>
					{/if}
					{#if Date.parse(next.startsAt) > Date.now() && (next.address || next.locationName)}
						<button class="leave-btn" disabled={locating} onclick={driveTimes}><Icon name="navigate" size={18} /> {locating ? tr("Checking traffic…") : tr("When to leave")}</button>
					{/if}
				</div>
			{/if}
			{@render extras(next)}
		</article>
	{/if}

	{#each [{ label: tr("Later today"), list: later }, { label: tr("Earlier today"), list: earlier }] as group (group.label)}
		{#if group.list.length}
			<section class="stack">
				<div class="section-title">{group.label}</div>
				{#each group.list as e (e.id)}
					{@const tag = tagOf(e)}
					{@const ans = answerOf(e)}
					<article class="card ev" class:cx={e.status === 'cancelled'} class:past={group.list === earlier}>
						<div class="row main">
							{@render timeTile(e)}
							<a class="grow what" href="/events/{e.id}">
								<span class="tag" style="--k:{tag.color}">{tag.text}</span>
								<span class="title">{e.displayTitle}</span>
								<span class="where">{e.status === 'cancelled' ? tr("Cancelled") : (e.locationName ?? tr("Location TBD"))}</span>
							</a>
							{#if e.status !== 'cancelled' && group.list === later}
								{#if rsvpable(e).length > 1}
									<a class="btn small outline" href="/events/{e.id}">{tr("RSVP")}</a>
								{:else if ans}
									<button class="small answered {ans}" onclick={() => (choosing = choosing === e.id ? '' : e.id)}>{tr(RSVP_LABEL[ans])}</button>
								{:else if rsvpable(e).length}
									<button class="small outline" onclick={() => (choosing = choosing === e.id ? '' : e.id)}>{tr("RSVP")}</button>
								{/if}
							{/if}
						</div>
						{#if choosing === e.id}{@render rsvpChoice(e)}{/if}
						{@render extras(e)}
					</article>
				{/each}
			</section>
		{/if}
	{/each}

	{#if !events.length && !t.scanEvents?.length}
		<div class="card empty">{tr("No events today. Rest and reset")}</div>
	{/if}

	{#if t.refGames.length}
		<section class="stack">
			<div class="section-title">{tr("You're reffing")}</div>
			{#each t.refGames as g (g.assignmentId)}
				<a class="card row item" href="/refs#{g.assignmentId}">
					<span class="tile"><Icon name="whistle" size={20} /></span>
					<span class="grow">
						<span class="tag">{tr(sport(g.sport).label)} · {trv(g.role)}{g.status === 'requested' ? tr(" · needs your answer") : ''}</span><br />
						<span class="bold">{g.title}</span><br />
						<span class="small muted">{time(g.startsAt)} · {g.locationName ?? ''}</span>
					</span>
					<span class="chev"><Icon name="chevron" size={18} /></span>
				</a>
			{/each}
		</section>
	{/if}

	{#if t.openSubRequests}
		<a class="card row item" href="/discover#subs">
			<span class="tile"><Icon name="hand" size={22} /></span>
			<span class="grow"><span class="bold">{(t.openSubRequests === 1 ? tr("1 team needs subs") : tr("{0} teams need subs", [t.openSubRequests]))}</span><br /><span class="small muted">{tr("This week · tap to volunteer")}</span></span>
			<span class="chev"><Icon name="chevron" size={18} /></span>
		</a>
	{/if}
</div>
{/if}

<style>
	.today { display: flex; flex-direction: column; gap: 22px; max-width: 720px; }
	.icon-btn.on { border-color: var(--brand); color: var(--brand-text); }
	.kids { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: -4px -16px 0; padding: 0 16px; }
	.kids .chip { flex: none; }

	/* The time, scoreboard-style: a dark tile in both themes. */
	.clock {
		flex: none; width: 74px; height: 64px; border-radius: 12px; background: var(--tile); color: var(--tile-text);
		display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
	}
	.clock:hover { text-decoration: none; }
	.clock .display-num { font-size: 1.85rem; letter-spacing: -0.01em; }
	.clock .ampm { font-family: var(--display); font-weight: 700; font-size: .72rem; letter-spacing: .12em; text-transform: uppercase; opacity: .85; }
	.main { gap: 14px; align-items: center; }
	.what { display: flex; flex-direction: column; gap: 3px; color: var(--text); align-items: flex-start; }
	.what:hover { text-decoration: none; }
	.title { font-weight: 600; font-size: 1.12rem; line-height: 1.2; }
	.where { color: var(--muted); font-size: .95rem; }

	.hero-card { padding: 16px; display: flex; flex-direction: column; gap: 14px; }
	.tags { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding-left: 4px; }
	.buttons { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
	.buttons > :only-child { grid-column: 1 / -1; }
	.buttons > * { padding: 14px 10px; font-size: 1.1rem; }
	.leave-btn { background: var(--surface-2); color: var(--text); }
	.leave-btn :global(.icon) { color: var(--brand-text); }
	.answered { background: var(--ok-soft); color: var(--ok); }
	.answered.no { background: var(--danger-soft); color: var(--danger); }
	.answered.maybe { background: var(--warn-soft); color: var(--warn); }
	.choice { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }

	.ev { padding: 12px 14px 12px 12px; display: flex; flex-direction: column; gap: 10px; }
	.ev .clock { width: 72px; height: 78px; }
	.ev .clock .display-num { font-size: 1.7rem; }
	.ev .what { gap: 4px; }
	.ev .tag { margin-left: 3px; }
	.ev.cx .title { text-decoration: line-through; color: var(--muted); }
	.ev.past { opacity: .7; }
	.ev .outline, .ev .answered { flex: none; }

	.item { padding: 14px 16px; gap: 14px; color: var(--text); }
	.item:hover { text-decoration: none; border-color: var(--faint); }
	.item .bold { font-size: 1.05rem; }
	.tile { width: 44px; height: 44px; border-radius: 12px; flex: none; display: grid; place-items: center; background: var(--surface-2); color: var(--brand-text); }
	.tile.kid { color: var(--k); background: color-mix(in srgb, var(--k) 16%, transparent); }
	.live-tile { color: #e11d48; }

	.need { padding: 12px 14px; gap: 12px; }
	.need a.grow { color: var(--text); }
	.need a.grow:hover { text-decoration: none; }
	.setup h2 { font-size: 1.3rem; }
	.step { color: var(--text); gap: 10px; }
	.step:hover { text-decoration: none; }
	.step.done .bold { text-decoration: line-through; color: var(--muted); }
	.box { width: 20px; height: 20px; border-radius: 6px; border: 2px solid var(--faint); display: grid; place-items: center; flex: none; }
	.done .box { background: var(--brand); border-color: var(--brand); color: #fff; }
	.scoreline { font-family: var(--display); font-weight: 700; font-size: 1rem; letter-spacing: .08em; text-transform: uppercase; }
	.scoreline.live { color: #e11d48; }
	.leave { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: .95rem; font-weight: 600; color: var(--brand-text); }
	.leave.soon { color: var(--warn); }
	.leave a { margin-left: 6px; }
	.links { gap: 8px; }
	.dot-live { width: 10px; height: 10px; border-radius: 50%; background: #e11d48; display: inline-block; animation: pulse 1.4s infinite; }
	@keyframes pulse { 50% { opacity: .3; } }
</style>
