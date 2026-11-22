<script lang="ts">
	import { tr, dateLocale, trv } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { time } from '#lib/format.ts';
	import { money } from '#lib/money.ts';
	import { sport } from '#lib/sports.ts';
	import type { OrgGame, OrgToday } from '#lib/types.ts';

	/** Organizer mode's Today: every game on every field, and what needs the organizer. */
	let { orgId }: { orgId: string } = $props();

	let t = $state<OrgToday | null>(null);
	let error = $state('');
	let scores = $state<Record<string, { home: string; away: string }>>({});

	async function load() {
		try {
			const start = new Date();
			start.setHours(0, 0, 0, 0);
			t = await api.get<OrgToday>(`/orgs/${orgId}/today?from=${start.toISOString()}&to=${new Date(start.getTime() + 86400_000).toISOString()}`);
		} catch (e) {
			error = errorText(e);
		}
	}

	async function enter(g: OrgGame) {
		const v = scores[g.matchId];
		if (!v) return;
		try {
			await api.post(`/matches/${g.matchId}/score`, { homeScore: Number(v.home), awayScore: Number(v.away) });
			await load();
		} catch (e) {
			error = errorText(e);
		}
	}

	async function decide(divisionId: string, teamId: string, action: 'accept' | 'decline') {
		try {
			await api.post(`/divisions/${divisionId}/teams/${teamId}`, { action });
			await load();
		} catch (e) {
			error = errorText(e);
		}
	}

	// Games by field, for the day.
	const byField = $derived(
		t ? [...new Set(t.games.map((g) => g.locationName ?? tr("No field set")))].map((f) => ({ field: f, games: t!.games.filter((g) => (g.locationName ?? tr("No field set")) === f) })) : []
	);
	const label = (g: OrgGame) => tr("{0} vs. {1}", [g.home?.name ?? 'TBD', g.away?.name ?? 'TBD']);
	const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric' }) : '');

	onMount(() => {
		load();
		const timer = setInterval(load, 30_000);
		return () => clearInterval(timer);
	});
</script>

{#if error}<div class="error-box">{error}</div>{/if}
{#if t}
	<div class="stack" style="gap:18px; max-width:960px">
		<div class="page-head">
			<div>
				<span class="kicker">{t.org.name}</span>
				<h1>{new Date().toLocaleDateString(dateLocale(), { weekday: 'long', month: 'long', day: 'numeric' })}</h1>
			</div>
			<div class="row wrap">
				<a class="btn small" href="/orgs/{t.org.id}"><Icon name="trophy" size={16} /> {tr("Leagues")}</a>
				{#if t.channelId}<a class="btn small" href="/chat/{t.channelId}"><Icon name="chat" size={16} /> {tr("Coaches channel")}</a>{/if}
				{#if t.org.public && t.org.slug}<a class="btn small ghost" href="/l/{t.org.slug}" target="_blank">{tr("Public page ↗")}</a>{/if}
			</div>
		</div>

		<div class="tiles">
			<div class="card pad tile"><span class="n">{t.games.length}</span><span class="small muted">{tr("games today")}</span></div>
			<div class="card pad tile" class:warn={t.scoresToEnter.length}><span class="n">{t.scoresToEnter.length}</span><span class="small muted">{tr("scores to enter")}</span></div>
			<div class="card pad tile" class:warn={t.needRefs.length}><span class="n">{t.needRefs.length}</span><span class="small muted">{tr("games without a ref (2 weeks)")}</span></div>
			<div class="card pad tile" class:warn={t.unpaid.count}><span class="n">{money(t.unpaid.cents)}</span><span class="small muted">{tr("{0} league fees unpaid", [t.unpaid.count])}</span></div>
		</div>

		<section class="stack">
			<h2>{tr("Today on every field")}</h2>
			{#each byField as f (f.field)}
				<div class="card">
					<div class="field"><Icon name="pin" size={16} /> {f.field}</div>
					{#each f.games as g (g.matchId)}
						<div class="game row wrap">
							<span class="when">{g.startsAt ? time(g.startsAt) : 'TBD'}</span>
							<span class="grow"><span class="bold">{label(g)}</span><br /><span class="small muted">{sport(g.sport).emoji} {g.leagueName} · {g.divisionName}</span></span>
							{#if g.live}<span class="badge accent">{tr("Live {0}–{1}{2}", [g.live.home, g.live.away, g.live.period ? ` · ${tr(g.live.period)}` : ''])}</span>{/if}
							{#if g.status === 'final'}<span class="badge">{tr("Final {0}–{1}", [g.homeScore, g.awayScore])}</span>{/if}
							<span class="small" class:missing={!g.refs.length}>{g.refs.length ? g.refs.map((r) => r.name).join(', ') : tr("No ref")}</span>
						</div>
					{/each}
				</div>
			{:else}
				<div class="card empty">{tr("No league games today.")}</div>
			{/each}
		</section>

		{#if t.scoresToEnter.length}
			<section class="stack">
				<h2>{tr("Scores to enter")}</h2>
				<div class="card">
					{#each t.scoresToEnter as g (g.matchId)}
						<div class="game row wrap">
							<span class="when">{day(g.startsAt)}</span>
							<span class="grow bold">{label(g)}<br /><span class="small muted">{g.divisionName}</span></span>
							<input class="sc" inputmode="numeric" aria-label={tr("{0} score", [g.home?.name])} placeholder={g.home?.name?.split(' ')[0]} oninput={(e) => (scores[g.matchId] = { ...(scores[g.matchId] ?? { home: '', away: '' }), home: e.currentTarget.value })} />
							<input class="sc" inputmode="numeric" aria-label={tr("{0} score", [g.away?.name])} placeholder={g.away?.name?.split(' ')[0]} oninput={(e) => (scores[g.matchId] = { ...(scores[g.matchId] ?? { home: '', away: '' }), away: e.currentTarget.value })} />
							<button class="small primary" onclick={() => enter(g)}>{tr("Save")}</button>
						</div>
					{/each}
				</div>
			</section>
		{/if}

		{#if t.needRefs.length}
			<section class="stack">
				<h2>{tr("Games without a ref")}</h2>
				<div class="card">
					{#each t.needRefs as g (g.matchId)}
						<a class="game row" href="/orgs/{t.org.id}#{g.divisionId}">
							<span class="when">{day(g.startsAt)} {g.startsAt ? time(g.startsAt) : ''}</span>
							<span class="grow">{label(g)} <span class="small muted">· {g.locationName ?? ''}</span></span>
							<span class="faint">›</span>
						</a>
					{/each}
				</div>
			</section>
		{/if}

		{#if t.registrations.length}
			<section class="stack">
				<h2>{tr("Teams waiting to join")}</h2>
				<div class="card">
					{#each t.registrations as r (r.divisionId + r.teamId)}
						<div class="game row wrap">
							<span class="grow"><span class="bold">{r.teamName}</span><br /><span class="small muted">{r.leagueName} · {r.divisionName}</span></span>
							<button class="small primary" onclick={() => decide(r.divisionId, r.teamId, 'accept')}>{tr("Accept")}</button>
							<button class="small" onclick={() => decide(r.divisionId, r.teamId, 'decline')}>{tr("Decline")}</button>
						</div>
					{/each}
				</div>
			</section>
		{/if}

		{#if t.freeAgents.length}
			<section class="stack">
				<h2>{tr("Players looking for a team")}</h2>
				<div class="card">
					{#each t.freeAgents as f (f.id)}
						<a class="game row" href="/orgs/{t.org.id}#{f.divisionId}">
							<span class="grow"><span class="bold">{f.playerName}</span> <span class="small muted">· {f.age} · {f.positions ?? tr("Any position")}</span><br /><span class="small muted">{f.leagueName} · {f.divisionName}</span></span>
							<span class="small">{tr("Place on a team ›")}</span>
						</a>
					{/each}
				</div>
			</section>
		{/if}
	</div>
{:else if !error}
	<p class="muted">{tr("Loading…")}</p>
{/if}

<style>
	.kicker { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .82rem; color: var(--accent); }
	.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
	.tile { display: flex; flex-direction: column; gap: 2px; }
	.tile .n { font-family: var(--display); font-weight: 700; font-size: 1.9rem; line-height: 1; }
	.tile.warn { border-top: 3px solid var(--accent); }
	.field { padding: 10px 16px; font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .05em; background: var(--surface-2); display: flex; gap: 6px; align-items: center; }
	.game { padding: 10px 16px; border-top: 1px solid var(--border); gap: 12px; color: var(--text); }
	a.game:hover { text-decoration: none; background: var(--surface-2); }
	.when { min-width: 72px; font-variant-numeric: tabular-nums; font-weight: 700; }
	.missing { color: var(--accent); font-weight: 600; }
	.sc { width: 64px; }
</style>
