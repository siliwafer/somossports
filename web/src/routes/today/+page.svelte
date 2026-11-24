<script lang="ts">
	import { tr, dateLocale, trv } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import { time, eventTypeLabel, duration, LONG_DRIVE_MINUTES } from '#lib/format.ts';
	import { sport } from '#lib/sports.ts';
	import { api, errorText } from '#lib/client/api.ts';
	import { money } from '#lib/money.ts';
	import { mode } from '#lib/client/mode.svelte.ts';
	import OrgToday from '#lib/components/OrgToday.svelte';
	import type { DriveTime, NeedsAnswer } from '#lib/types.ts';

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

	// Live streams start and stop; keep the page current.
	onMount(() => {
		const timer = setInterval(() => invalidateAll(), 30_000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head><title>{tr("Today · TeamLedger")}</title></svelte:head>

{#if orgMode}
	<OrgToday orgId={orgMode} />
{:else}
<div class="stack" style="gap:18px; max-width:860px">
	<div class="page-head">
		<div>
			<span class="kicker">{new Date().toLocaleDateString(dateLocale(), { weekday: 'long' })}</span>
			<h1>{new Date().toLocaleDateString(dateLocale(), { month: 'long', day: 'numeric' })}</h1>
		</div>
	</div>

	{#if t.kids.length > 1}
		<div class="row wrap kids" role="group" aria-label={tr("Show one player")}>
			<button class="chip" class:on={!kid} onclick={() => (kid = '')}>{tr("Everyone")}</button>
			{#each t.kids as k (k.id)}
				<button class="chip" class:on={kid === k.id} onclick={() => (kid = kid === k.id ? '' : k.id)} style="--k:{k.color}"><span class="dot" style="background:{k.color}"></span>{k.firstName}</button>
			{/each}
		</div>
	{/if}
	{#if error}<div class="error-box">{error}</div>{/if}

	{#if setupLeft && !hideSetup}
		<section class="card pad stack setup">
			<div class="row between"><h2>{tr("Getting started")}</h2><button class="small ghost" onclick={dismissSetup}>{tr("Hide")}</button></div>
			{#each setup as s (s.id)}
				<a class="row step" href={s.href} class:done={s.done}><span class="box">{#if s.done}<Icon name="check" size={14} />{/if}</span><span class="grow"><span class="bold">{s.title}</span> <span class="small muted">{s.detail}</span></span></a>
			{/each}
		</section>
	{/if}

	{#if t.liveNow.length}
		<section class="stack">
			<h2 class="row"><span class="dot-live"></span> {tr("Live now")}</h2>
			{#each t.liveNow as s (s.streamId)}
				<a class="card pad row live" href="/events/{s.eventId}/video" style="--c:{s.teamColor}">
					<Icon name="live" size={22} />
					<span class="grow"><span class="bold">{s.title}</span><br /><span class="small muted">{tr("{0} is streaming · since {1}", [s.startedBy ?? tr("Someone"), time(s.startedAt)])}</span></span>
					<span class="btn btn-primary small">{tr("Watch")}</span>
				</a>
			{/each}
		</section>
	{/if}

	{#if needs.length}
		<section class="stack" id="needs">
			<h2>{tr("Needs you")} <span class="faint small">{needs.length}</span></h2>
			<div class="card">
				{#each needs as n (n.id)}
					<div class="need row wrap">
						<span class="nicon" style={n.color ? `background:${n.color}; color:#fff` : ''}><Icon name={NEED_ICON[n.kind]} size={16} /></span>
						<a class="grow" href={n.href}>
							<span class="bold">{n.kind === 'rsvp' ? n.detail : n.title}</span><br />
							<span class="small muted">{n.kind === 'rsvp' ? `${n.title} · ${new Date(n.startsAt!).toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric' })} ${time(n.startsAt!)}` : n.detail}{n.kind !== 'rsvp' && n.startsAt ? ` · ${n.kind === 'payment' ? 'due ' : ''}${new Date(n.startsAt).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })}` : ''}</span>
						</a>
						{#if n.kind === 'rsvp'}
							{#if answered[n.id]}
								<span class="badge {answered[n.id] === 'yes' ? 'brand' : ''}">{answered[n.id] === 'yes' ? tr("Going") : answered[n.id] === 'no' ? tr("Can’t go") : tr("Maybe")}</span>
							{:else}
								<span class="row" style="gap:4px">
									<button class="small primary" onclick={() => rsvp(n, 'yes')}>{tr("Going")}</button>
									<button class="small" onclick={() => rsvp(n, 'no')}>{tr("Can’t")}</button>
									<button class="small ghost" onclick={() => rsvp(n, 'maybe')}>{tr("Maybe")}</button>
								</span>
							{/if}
						{:else if n.kind === 'payment'}
							<button class="small primary" onclick={() => pay(n)}>{tr("Pay {0}", [money(n.amountCents ?? 0)])}</button>
						{:else}
							<a class="btn small" href={n.href}>{tr("Open")}</a>
						{/if}
					</div>
				{/each}
			</div>
		</section>
	{/if}

	<section class="stack">
		<div class="row between wrap">
			<h2>{tr("On today")}</h2>
			{#if events.some((e) => e.status === 'scheduled' && Date.parse(e.startsAt) > Date.now())}
				<button class="small ghost" disabled={locating} onclick={driveTimes}><Icon name="car" size={16} /> {locating ? tr("Checking traffic…") : tr("When to leave")}</button>
			{/if}
		</div>
		{#each events as e (e.id)}
			<article class="card pad stack ev" class:now={happening(e)} class:cx={e.status === 'cancelled'} style="--c:{e.teamColor}">
				<div class="row between wrap">
					<span class="kicker">{sport(e.sport).emoji} {eventTypeLabel(e.type, e.sport)}{#if happening(e)} · <span class="on">{tr("happening now")}</span>{/if}{#if e.asSub} {tr("· subbing")}{/if}</span>
					<span class="bold">{time(e.startsAt)}–{time(e.endsAt)}</span>
				</div>
				<a class="title" href="/events/{e.id}">{e.displayTitle}</a>
				<span class="small muted">{e.locationName ?? tr("Location TBD")}{e.arriveAt ? ` · arrive ${time(e.arriveAt)}` : ''}</span>
				{#if e.score}
					<span class="scoreline" class:live={e.score.status === 'live'}>{e.score.status === 'live' ? tr("● Live") : tr("Final")} · {e.teamName.split(' ').slice(0, 2).join(' ')} {e.score.us}, {e.opponent ?? tr("Opponent")} {e.score.them}{e.score.period && e.score.status === 'live' ? ` · ${tr(e.score.period)}` : ''}</span>
				{/if}
				{#if drives[e.id]}
					{@const d = drives[e.id]!}
					<span class="leave" class:soon={d.minutes <= LONG_DRIVE_MINUTES && Date.parse(d.leaveAt) - Date.now() < 15 * 60_000}>
						<Icon name="car" size={14} /> {d.minutes > LONG_DRIVE_MINUTES ? '' : `${Date.parse(d.leaveAt) <= Date.now() ? tr("Leave now") : tr("Leave by {0}", [time(d.leaveAt)])} · `}{d.source === 'traffic' ? tr("{0} with traffic", [duration(d.minutes)]) : tr("{0} drive", [duration(d.minutes)])}{d.from === 'home' ? tr(" from home") : ''}
					</span>
				{:else if drives[e.id] === null}
					<span class="small faint">{tr("Couldn’t work out the drive. Allow location, or add your home address in Settings.")}</span>
				{/if}
				<div class="row wrap">
					{#if e.liveStreams}<a class="btn btn-primary small" href="/events/{e.id}/video"><Icon name="live" size={16} /> {tr("Watch live ({0})", [e.liveStreams])}</a>{/if}
					{#if e.canGoLive}<a class="btn small" href="/events/{e.id}/video?golive=1"><Icon name="video" size={16} /> {tr("Go live")}</a>{/if}
					{#if e.recordings}<a class="btn small" href="/events/{e.id}/video"><Icon name="video" size={16} /> {tr("Game video ({0})", [e.recordings])}</a>{/if}
					{#if e.mapsUrl}<a class="btn small ghost" href={e.mapsUrl} target="_blank" rel="noopener"><Icon name="pin" size={16} /> {tr("Directions")}</a>{/if}
				</div>
			</article>
		{:else}
			<div class="card empty">{tr("Nothing on today. Enjoy the day off.")}</div>
		{/each}
	</section>

	{#if t.refGames.length}
		<section class="stack">
			<h2><Icon name="whistle" size={20} /> {tr("You're reffing")}</h2>
			{#each t.refGames as g (g.assignmentId)}
				<a class="card pad stack" href="/refs#{g.assignmentId}">
					<span class="kicker">{tr(sport(g.sport).label)} · {trv(g.role)}{g.status === 'requested' ? tr(" · needs your answer") : ''}</span>
					<span class="bold">{g.title}</span>
					<span class="small muted">{time(g.startsAt)} · {g.locationName ?? ''}</span>
				</a>
			{/each}
		</section>
	{/if}

	{#if t.openSubRequests}
		<a class="card pad row" href="/discover#subs"><Icon name="hand" size={20} /> <span class="grow">{(t.openSubRequests === 1 ? tr("1 team is looking for subs this week") : tr("{0} teams are looking for subs this week", [t.openSubRequests]))}</span><span class="faint">›</span></a>
	{/if}
</div>
{/if}

<style>
	.kicker { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .82rem; color: var(--accent); }
	.ev { border-left: 5px solid var(--c); }
	.ev.now { box-shadow: 0 0 0 2px var(--accent); }
	.ev.cx .title { text-decoration: line-through; color: var(--muted); }
	.title { font-family: var(--display); font-weight: 700; font-size: 1.3rem; color: var(--text); }
	.on { color: var(--ok); }
	.kids { gap: 6px; }
	.chip { padding: 5px 12px; border-radius: 999px; font-size: .9rem; min-height: 0; display: inline-flex; align-items: center; gap: 6px; }
	.chip.on { background: var(--brand); color: var(--brand-ink); border-color: var(--brand); }
	.dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
	.need { padding: 12px 16px; border-bottom: 1px solid var(--border); gap: 12px; }
	.need:last-child { border-bottom: none; }
	.need a.grow { color: var(--text); }
	.need a.grow:hover { text-decoration: none; }
	.nicon { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-2); flex: none; }
	.setup { border-top: 4px solid var(--brand); }
	.step { color: var(--text); gap: 10px; }
	.step.done .bold { text-decoration: line-through; color: var(--muted); }
	.box { width: 18px; height: 18px; border-radius: 5px; border: 2px solid var(--border); display: grid; place-items: center; flex: none; }
	.done .box { background: var(--ok); border-color: var(--ok); color: #fff; }
	.scoreline { font-family: var(--display); font-weight: 700; font-size: 1.05rem; letter-spacing: .02em; }
	.scoreline.live { color: #e11d48; }
	.leave { display: inline-flex; align-items: center; gap: 6px; font-size: .9rem; font-weight: 600; color: var(--brand); }
	.leave.soon { color: var(--accent); }
	.live { color: var(--text); border-left: 5px solid var(--c); gap: 12px; }
	.live:hover { text-decoration: none; }
	.dot-live { width: 10px; height: 10px; border-radius: 50%; background: #e11d48; display: inline-block; animation: pulse 1.4s infinite; }
	@keyframes pulse { 50% { opacity: .3; } }
</style>
