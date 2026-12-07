<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import Logo from '#lib/components/Logo.svelte';
	import { sport } from '#lib/sports.ts';
	import type { PublicDivision } from '#lib/types.ts';
	import Seo from '#lib/components/Seo.svelte';
	import { LOCALES } from '#lib/i18n/core.ts';
	import { SITE, SITE_NAME, HREFLANG } from '#lib/seo.ts';
	import { page } from '$app/state';

	let { data } = $props();
	const o = $derived(data.org);
	let leagueId = $state('');
	const league = $derived(o.leagues.find((l) => l.id === leagueId) ?? o.leagues[0]);

	const when = (iso: string | null) =>
		iso ? new Date(iso).toLocaleString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: o.timeZone, timeZoneName: 'short' }) : 'TBD';
	const rounds = (d: PublicDivision) => [...new Set(d.games.map((g) => g.round))].sort((a, b) => a - b);
	const roundName = (d: PublicDivision, r: number) => {
		if (d.format === 'round_robin') return tr("Week {0}", [r]);
		const last = Math.max(...d.games.map((g) => g.round));
		return r === last ? tr("Final") : r === last - 1 ? tr("Semifinals") : r === last - 2 ? tr("Quarterfinals") : tr("Round {0}", [r]);
	};
	const gender = (g: string) => ({ coed: tr("Coed"), girls: tr("Girls"), boys: tr("Boys"), women: tr("Women"), men: tr("Men"), open: tr("Open") })[g] ?? g;

	// Search engines: the organization, and its coming games as sports events.
	const sports = $derived([...new Set(o.leagues.map((l) => tr(sport(l.sport).label)))]);
	const place = $derived(o.city ? `${o.name}, ${o.city}` : o.name);
	const seoTitle = $derived(tr("{0} · Schedules, scores and standings", [place]));
	const seoDescription = $derived(
		[tr("Game schedules, scores, brackets and standings for {0}.", [place]), o.leagues.map((l) => `${l.name} (${l.season})`).join(', '), o.about ?? ''].filter(Boolean).join(' ')
	);
	const url = $derived(`${SITE}/l/${o.slug}`);
	const structured = $derived.by(() => {
		const org = {
			'@type': 'SportsOrganization',
			'@id': `${url}#organization`,
			name: o.name,
			url,
			...(o.about ? { description: o.about } : {}),
			...(o.city ? { location: { '@type': 'Place', name: o.city, address: { '@type': 'PostalAddress', addressLocality: o.city } } } : {}),
			sport: sports
		};
		const now = Date.now();
		const games = o.leagues
			.flatMap((l) => l.divisions.flatMap((d) => d.games.map((g) => ({ l, d, g }))))
			.filter(({ g }) => g.startsAt && g.home && g.away && Date.parse(g.startsAt) > now - 86400_000)
			.sort((a, b) => Date.parse(a.g.startsAt!) - Date.parse(b.g.startsAt!))
			.slice(0, 60)
			.map(({ l, d, g }) => ({
				'@type': 'SportsEvent',
				name: `${g.home} vs. ${g.away} · ${l.name} ${d.name}`,
				startDate: g.startsAt,
				eventStatus: g.status === 'cancelled' ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
				eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
				sport: tr(sport(l.sport).label),
				homeTeam: { '@type': 'SportsTeam', name: g.home },
				awayTeam: { '@type': 'SportsTeam', name: g.away },
				competitor: [{ '@type': 'SportsTeam', name: g.home }, { '@type': 'SportsTeam', name: g.away }],
				location: { '@type': 'Place', name: g.locationName ?? place, ...(o.city ? { address: { '@type': 'PostalAddress', addressLocality: o.city } } : {}) },
				organizer: { '@id': `${url}#organization` },
				url
			}));
		return [
			org,
			{
				'@type': 'BreadcrumbList',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${SITE}/` },
					{ '@type': 'ListItem', position: 2, name: o.name, item: url }
				]
			},
			...games
		];
	});
</script>

<Seo title={seoTitle} description={seoDescription} data={structured} />

<div class="pub">
	<header>
		<div class="inner">
			<span class="kicker">{o.city ?? tr("Leagues")}</span>
			<h1>{o.name}</h1>
			{#if o.about}<p>{o.about}</p>{/if}
			{#if o.leagues.length > 1}
				<nav class="tabs">
					{#each o.leagues as l (l.id)}
						<button class:on={league?.id === l.id} onclick={() => (leagueId = l.id)}>{sport(l.sport).emoji} {l.name}</button>
					{/each}
				</nav>
			{/if}
		</div>
	</header>

	<main class="inner">
		{#if league}
			<div class="lh">
				<h2>{sport(league.sport).emoji} {league.name}</h2>
				<span class="muted">{league.season}{league.registrationOpen ? tr(" · Registration open") : ''}</span>
			</div>
			{#each league.divisions as d (d.id)}
				<section class="div">
					<h3>{d.name} <span class="muted small">{[d.ageGroup, gender(d.gender), d.format === 'round_robin' ? tr("Round robin") : tr("Bracket")].filter(Boolean).join(' · ')}</span></h3>
					{#if !d.games.length}
						<p class="muted">{d.teams.length ? `${d.teams.length} ${d.teams.length === 1 ? 'team' : 'teams'}: ${d.teams.join(', ')}. Schedule coming soon.` : tr("Teams are signing up.")}</p>
					{:else}
						{#if d.standings.length}
							<div class="tablewrap">
								<table>
									<thead><tr><th>{tr("Team")}</th><th>{tr("GP")}</th><th>W</th><th>L</th><th>T</th><th>+/-</th><th>{tr("Pts")}</th></tr></thead>
									<tbody>
										{#each d.standings as s, i (s.teamId)}
											<tr><td><span class="rank">{i + 1}</span> {s.teamName}</td><td>{s.played}</td><td>{s.w}</td><td>{s.l}</td><td>{s.t}</td><td>{s.diff > 0 ? '+' : ''}{s.diff}</td><td class="bold">{s.pts}</td></tr>
										{/each}
									</tbody>
								</table>
							</div>
						{/if}
						<div class="rounds" class:bracket={d.format === 'single_elim'}>
							{#each rounds(d) as r (r)}
								<div class="round">
									<h4>{roundName(d, r)}</h4>
									{#each d.games.filter((g) => g.round === r) as g, i (i)}
										<div class="game" class:final={g.status === 'final'}>
											<div class="t" class:win={g.status === 'final' && (g.homeScore ?? 0) > (g.awayScore ?? 0)}><span>{g.home ?? (g.status === 'final' ? tr("Bye") : 'TBD')}</span><span>{g.homeScore ?? ''}</span></div>
											<div class="t" class:win={g.status === 'final' && (g.awayScore ?? 0) > (g.homeScore ?? 0)}><span>{g.away ?? (g.status === 'final' ? tr("Bye") : 'TBD')}</span><span>{g.awayScore ?? ''}</span></div>
											<div class="meta">{g.status === 'final' ? tr("Final") : when(g.startsAt)}{g.locationName ? ` · ${g.locationName}` : ''}</div>
										</div>
									{/each}
								</div>
							{/each}
						</div>
					{/if}
				</section>
			{/each}
		{:else}
			<p class="muted">{tr("No leagues yet.")}</p>
		{/if}
		<footer>
			<a href="/" class="by"><Logo size={20} /> <span class="small muted">{tr("Schedules by Somos Sports")}</span></a>
			<nav class="langs" aria-label={tr("Language")}>
				{#each LOCALES as l (l.id)}<a class="small" href="{page.url.pathname}?lang={l.id}" hreflang={HREFLANG[l.id]} lang={HREFLANG[l.id]} data-sveltekit-reload>{l.label}</a>{/each}
			</nav>
		</footer>
	</main>
</div>

<style>
	.pub { min-height: 100vh; background: var(--bg); }
	.inner { max-width: 1040px; margin: 0 auto; padding: 0 16px; }
	header { background: var(--ink-panel); color: var(--ink-panel-text); padding: 36px 0 0; }
	header h1 { font-size: clamp(2rem, 5vw, 3rem); color: inherit; margin: 4px 0 8px; }
	header p { max-width: 640px; opacity: .8; margin: 0 0 16px; }
	.kicker { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: #f0521c; font-size: .85rem; }
	.tabs { display: flex; gap: 4px; overflow-x: auto; }
	.tabs button { background: transparent; border: none; color: inherit; opacity: .7; border-radius: var(--radius-sm) var(--radius-sm) 0 0; padding: 10px 14px; font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .04em; white-space: nowrap; }
	.tabs button.on { opacity: 1; background: var(--bg); color: var(--text); }
	main { padding-top: 24px !important; padding-bottom: 60px !important; display: flex; flex-direction: column; gap: 26px; }
	.lh { display: flex; flex-direction: column; gap: 2px; }
	.div { display: flex; flex-direction: column; gap: 12px; }
	h3 { font-size: 1.3rem; display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
	.tablewrap { overflow-x: auto; }
	table { border-collapse: collapse; width: 100%; max-width: 560px; background: var(--surface); border-radius: var(--radius-sm); overflow: hidden; }
	th, td { padding: 8px 10px; text-align: center; border-bottom: 1px solid var(--border); font-variant-numeric: tabular-nums; }
	th:first-child, td:first-child { text-align: left; }
	thead th { font-family: var(--display); text-transform: uppercase; font-size: .8rem; letter-spacing: .06em; background: var(--surface-2); }
	.rank { display: inline-block; width: 1.4em; color: var(--muted); }
	.rounds { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
	.rounds.bracket { grid-auto-flow: column; grid-template-columns: none; grid-auto-columns: minmax(210px, 1fr); overflow-x: auto; align-items: center; }
	.round { display: flex; flex-direction: column; gap: 10px; }
	h4 { font-family: var(--display); text-transform: uppercase; letter-spacing: .06em; font-size: .85rem; color: var(--muted); margin: 0; }
	.game { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; }
	.t { display: flex; justify-content: space-between; padding: 7px 10px; border-bottom: 1px solid var(--border); font-variant-numeric: tabular-nums; }
	.t.win { font-weight: 700; }
	.meta { font-size: .78rem; color: var(--muted); padding: 5px 10px; background: var(--surface-2); }
	footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; border-top: 1px solid var(--border); padding-top: 16px; }
	footer .by { display: inline-flex; align-items: center; gap: 8px; color: inherit; }
	footer .langs { display: flex; gap: 12px; }
	footer .langs a { color: var(--muted); }
</style>
