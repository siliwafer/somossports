<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { invalidateAll, goto } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import ReportDialog from '#lib/components/ReportDialog.svelte';
	import DivisionTools from '#lib/components/DivisionTools.svelte';
	import OrgPlayerFee from '#lib/components/OrgPlayerFee.svelte';
	import Payouts from '#lib/components/Payouts.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { shareOrCopy } from '#lib/client/share.ts';
	import { dateTime, fromLocalInput } from '#lib/format.ts';
	import { SPORTS, sport } from '#lib/sports.ts';
	import type { Division, Match } from '#lib/types.ts';

	let { data } = $props();
	const o = $derived(data.org);
	const canRefs = $derived(o.canManage || o.roles.includes('ref_coordinator'));
	let error = $state('');
	let newLeague = $state<{ name: string; sport: string; season: string } | null>(null);
	let newDiv = $state<{ leagueId: string; name: string; ageGroup: string; gender: string; format: string; maxTeams: string } | null>(null);
	let scheduling = $state<{ divisionId: string; firstGameAt: string; gameMinutes: number; daysBetweenRounds: number; locationName: string; address: string } | null>(null);
	let scoring = $state<{ id: string; home: string; away: string } | null>(null);
	/** Moving a league game: both teams' schedules follow, and both teams and the refs are told. */
	let moving = $state<{ id: string; when: string; place: string } | null>(null);
	const localInput = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
	let refFor = $state<string | null>(null);
	let staffEmail = $state('');
	let staffRole = $state('scheduler');
	let newVenue = $state<{ name: string; address: string } | null>(null);
	let newSale = $state<{ venueId: string; matchId: string; title: string; startsAt: string } | null>(null);
	let games = $state<{ id: string; title: string; detail: string; startsAt: string }[]>([]);
	async function openSale() {
		newSale = { venueId: o.venues[0]?.id ?? '', matchId: '', title: '', startsAt: '' };
		games = await api.get<typeof games>(`/orgs/${o.id}/ticketable-matches`).catch(() => []);
	}
	const SALE: Record<string, string> = { draft: 'Draft', on_sale: 'On sale', closed: 'Sales closed', cancelled: 'Cancelled' };
	const ROLE: Record<string, string> = { admin: 'Admin', scheduler: 'Scheduler', ref_coordinator: 'Ref coordinator', ticketing: 'Ticketing', scanner: 'Ticket scanner' };

	async function run(fn: () => Promise<unknown>) {
		error = '';
		try {
			await fn();
			await invalidateAll();
		} catch (e) {
			error = errorText(e);
		}
	}
	const GENDER = { coed: 'Coed', girls: 'Girls', boys: 'Boys', women: 'Women', men: 'Men', open: 'Open' } as Record<string, string>;
	const rounds = (d: Division) => [...new Set(d.matches.map((m) => m.round))].map((r) => ({ round: r, matches: d.matches.filter((m) => m.round === r) }));
	const label = (m: Match, side: 'home' | 'away') => m[side].name ?? (m.status === 'final' && !m[side].teamId ? tr("Bye") : 'TBD');
</script>

<svelte:head><title>{tr("{0} · Somos Sports", [o.name])}</title></svelte:head>

<div class="stack" style="gap:18px">
	<a href="/orgs" class="back">{tr("← Organizations")}</a>
	<div class="page-head" style="flex-direction:column; align-items:flex-start; gap:6px">
		<h1>{o.name}</h1>
		<p class="muted">{o.city ?? ''}{o.about ? ` · ${o.about}` : ''}</p>
		{#if !o.isAdmin}<ReportDialog targetKind="org" targetId={o.id} name={o.name} />{/if}
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}

	{#if o.isAdmin}
		<div class="card pad row wrap">
			<span class="grow"><span class="bold">{tr("Public league page")}</span><br /><span class="small muted">{o.public && o.slug ? tr("Schedules, brackets and standings anyone can see. Team names only: no players or addresses.") : tr("Publish schedules, brackets and standings for your website.")}</span></span>
			{#if o.public && o.slug}
				<a class="btn small" href="/l/{o.slug}" target="_blank">/l/{o.slug} ↗</a>
				<button class="small ghost" onclick={() => shareOrCopy({ title: o.name, url: `${location.origin}/l/${o.slug}` })}>{tr("Share link")}</button>
				<button class="small ghost" onclick={() => run(() => api.put(`/orgs/${o.id}/public`, { public: false }))}>{tr("Unpublish")}</button>
			{:else}
				<button class="small primary" onclick={() => run(() => api.put(`/orgs/${o.id}/public`, { public: true }))}>{tr("Publish")}</button>
			{/if}
		</div>
	{/if}

	<OrgPlayerFee orgId={o.id} fee={o.playerFee} admin={o.isAdmin} />
	{#if o.isAdmin}<Payouts kind="org" id={o.id} />{/if}

	{#if o.canManage}
		<div class="row wrap">
			<button class="small" onclick={() => (newLeague = { name: '', sport: 'soccer', season: '' })}><Icon name="plus" size={16} /> {tr("New league")}</button>
		</div>
		{#if newLeague}
			<form class="card pad stack" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.post(`/orgs/${o.id}/leagues`, newLeague), (newLeague = null))))}>
				<div class="grid-2">
					<label class="field">{tr("League name")} <input bind:value={newLeague.name} required placeholder={tr("Spring Rec Soccer")} /></label>
					<label class="field">{tr("Sport")} <select bind:value={newLeague.sport}>{#each SPORTS as s (s.id)}<option value={s.id}>{s.emoji} {tr(s.label)}</option>{/each}</select></label>
					<label class="field">{tr("Season")} <input bind:value={newLeague.season} required placeholder={tr("Spring 2027")} /></label>
				</div>
				<div class="row"><button class="primary small">{tr("Create league")}</button><button type="button" class="small ghost" onclick={() => (newLeague = null)}>{tr("Cancel")}</button></div>
			</form>
		{/if}
	{/if}

	{#if o.venues.length || o.canTicket}
		<section class="stack">
			<div class="row between wrap">
				<h2>{tr("Venues")}</h2>
				{#if o.canTicket}<button class="small" onclick={() => (newVenue = { name: '', address: '' })}><Icon name="plus" size={16} /> {tr("New venue")}</button>{/if}
			</div>
			{#if newVenue}
				<form class="card pad stack" onsubmit={(e) => (e.preventDefault(), run(async () => { const v = await api.post<{ id: string }>(`/orgs/${o.id}/venues`, newVenue); newVenue = null; await goto(`/venues/${v.id}`); }))}>
					<div class="grid-2">
						<label class="field">{tr("Venue name")} <input bind:value={newVenue.name} required maxlength="80" placeholder={tr("Central Park Stadium")} /></label>
						<label class="field">{tr("Address")} <input bind:value={newVenue.address} maxlength="200" /></label>
					</div>
					<div class="row"><button class="primary small">{tr("Create venue")}</button><button type="button" class="small ghost" onclick={() => (newVenue = null)}>{tr("Cancel")}</button></div>
				</form>
			{/if}
			<div class="venues">
				{#each o.venues as v (v.id)}
					<a class="card pad stack venue" href="/venues/{v.id}">
						<span class="bold">{v.name}</span>
						<span class="small muted">{v.address ?? ''}</span>
						<span class="small">{v.hasChart ? tr("{0} sections · capacity {1}", [v.sectionCount, v.capacity.toLocaleString()]) : tr("No seating chart yet")}</span>
					</a>
				{:else}
					<p class="small muted">{tr("Add the fields, gyms and stadiums you run to sell tickets for games and events there.")}</p>
				{/each}
			</div>
		</section>
	{/if}

	{#if data.ticketEvents.length || (o.canTicket && o.venues.length)}
		<section class="stack">
			<div class="row between wrap">
				<h2>{tr("Ticket sales")}</h2>
				{#if o.canTicket && o.venues.length}<button class="small" onclick={openSale}><Icon name="plus" size={16} /> {tr("Sell tickets")}</button>{/if}
			</div>
			{#if newSale}
				<form class="card pad stack" onsubmit={(e) => (e.preventDefault(), run(async () => { const ev = await api.post<{ id: string }>(`/orgs/${o.id}/ticket-events`, { venueId: newSale!.venueId, matchId: newSale!.matchId || undefined, title: newSale!.title || undefined, startsAt: newSale!.matchId ? undefined : fromLocalInput(newSale!.startsAt) }); newSale = null; await goto(`/ticket-events/${ev.id}`); }))}>
					<div class="grid-2">
						<label class="field">{tr("Venue")} <select bind:value={newSale.venueId} required>{#each o.venues as v (v.id)}<option value={v.id}>{v.name}</option>{/each}</select></label>
						<label class="field">{tr("For a league game")}
							<select bind:value={newSale.matchId}>
								<option value="">{tr("No, a separate event")}</option>
								{#each games as g (g.id)}<option value={g.id}>{g.title} · {dateTime(g.startsAt)}</option>{/each}
							</select>
						</label>
						<label class="field">{tr("Event name")} <input bind:value={newSale.title} maxlength="120" required={!newSale.matchId} placeholder={newSale.matchId ? tr("The game’s teams") : tr("Spring Cup Final")} /></label>
						{#if !newSale.matchId}<label class="field">{tr("Starts")} <input type="datetime-local" bind:value={newSale.startsAt} required /></label>{/if}
					</div>
					<div class="row"><button class="primary small">{tr("Next: set prices")}</button><button type="button" class="small ghost" onclick={() => (newSale = null)}>{tr("Cancel")}</button></div>
				</form>
			{/if}
			<div class="venues">
				{#each data.ticketEvents as t (t.id)}
					<a class="card pad stack venue" href="/ticket-events/{t.id}">
						<span class="row"><span class="bold grow">{t.title}</span><span class="badge {t.status === 'on_sale' ? 'ok' : ''}">{tr(SALE[t.status])}</span></span>
						<span class="small muted">{dateTime(t.startsAt)} · {t.venueName}</span>
						<span class="small">{t.capacity == null ? tr("{0} sold", [t.sold.toLocaleString()]) : tr("{0} of {1} sold", [t.sold.toLocaleString(), t.capacity.toLocaleString()])}{t.parkingCapacity ? ` · ${tr("{0} parking", [t.parkingSold.toLocaleString()])}` : ''}</span>
					</a>
				{:else}
					<p class="small muted">{tr("Sell tickets for games and events at your venues, priced by section.")}</p>
				{/each}
			</div>
		</section>
	{/if}

	{#each o.leagues as l (l.id)}
		<section class="stack" id={l.id}>
			<div class="row between wrap">
				<h2>{sport(l.sport).emoji} {l.name} <span class="small muted">{l.season}</span></h2>
				<div class="row">
					<span class="badge {l.registrationOpen ? 'ok' : ''}">{l.registrationOpen ? tr("Taking teams") : tr("Registration closed")}</span>
					{#if l.canManage}
						<button class="small" onclick={() => run(() => api.patch(`/leagues/${l.id}`, { registrationOpen: !l.registrationOpen }))}>{l.registrationOpen ? tr("Close registration") : tr("Open registration")}</button>
						<button class="small" onclick={() => (newDiv = { leagueId: l.id, name: '', ageGroup: '', gender: 'coed', format: 'single_elim', maxTeams: '' })}>{tr("+ Division")}</button>
						{#if o.isAdmin && !l.forms?.some((f) => f.kind === 'waiver')}<a class="btn small" title={tr("Every player in this league signs it")} href="/forms/new?league={l.id}&kind=waiver">{tr("+ League waiver")}</a>{/if}
						{#if o.isAdmin}<a class="btn small" title={tr("Every player in this league fills it in")} href="/forms/new?league={l.id}&kind=custom">{tr("+ League form")}</a>{/if}
					{/if}
				</div>
			</div>
			{#if l.forms?.length}
				<div class="row wrap small">
					{#each l.forms as f (f.id)}<a class="chip" href="/forms/{f.id}">{f.title} · {tr('{0} of {1} signed', [f.done, f.total])}</a>{/each}
				</div>
			{/if}
			{#if newDiv?.leagueId === l.id}
				<form class="card pad stack" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.post(`/leagues/${l.id}/divisions`, { ...newDiv, maxTeams: Number(newDiv!.maxTeams) || null }), (newDiv = null))))}>
					<div class="grid-2">
						<label class="field">{tr("Division name")} <input bind:value={newDiv.name} required placeholder={tr("U10 Coed")} /></label>
						<label class="field">{tr("Ages")} <input bind:value={newDiv.ageGroup} placeholder="U10" /></label>
						<label class="field">{tr("Who plays")} <select bind:value={newDiv.gender}>{#each Object.entries(GENDER) as [k, v]}<option value={k}>{v}</option>{/each}</select></label>
						<label class="field">{tr("Format")} <select bind:value={newDiv.format}><option value="single_elim">{tr("Bracket (single elimination)")}</option><option value="round_robin">{tr("Round robin")}</option></select></label>
						<label class="field">{tr("Max teams")} <input type="number" min="2" bind:value={newDiv.maxTeams} placeholder={tr("No limit")} /></label>
					</div>
					<div class="row"><button class="primary small">{tr("Add division")}</button><button type="button" class="small ghost" onclick={() => (newDiv = null)}>{tr("Cancel")}</button></div>
				</form>
			{/if}

			{#each l.divisions as d (d.id)}
				{@const accepted = d.teams.filter((t) => t.status === 'accepted')}
				<article class="card pad stack">
					<div class="row between wrap" id={d.id}>
						<h3>{d.name} <span class="small muted">{tr("{0}{1} · {2} · {3}{4} teams", [tr(GENDER[d.gender] ?? d.gender), d.ageGroup ? ` · ${d.ageGroup}` : '', d.format === 'single_elim' ? tr("Bracket") : tr("Round robin"), accepted.length, d.maxTeams ? `/${d.maxTeams}` : ''])}</span></h3>
						{#if l.canManage && !d.scheduled && accepted.length >= 2}
							<button class="small primary" onclick={() => (scheduling = { divisionId: d.id, firstGameAt: '', gameMinutes: 60, daysBetweenRounds: 7, locationName: '', address: '' })}>{(d.format === 'single_elim' ? tr("Make the bracket") : tr("Make the schedule"))}</button>
						{/if}
					</div>
					<DivisionTools {d} manage={l.canManage} admin={o.isAdmin} />
					<div class="teams">
						{#each d.teams as t (t.teamId)}
							<div class="row team" style="--c:{t.color}">
								<span class="grow">{t.seed ? `${t.seed}. ` : ''}<span class="bold">{t.name}</span>{#if d.scheduled} <span class="small muted">{t.wins}–{t.losses}{t.ties ? `–${t.ties}` : ''}</span>{/if}</span>
								{#if t.status === 'pending'}
									{#if l.canManage}
										<button class="small primary" onclick={() => run(() => api.post(`/divisions/${d.id}/teams/${t.teamId}`, { action: 'accept' }))}>{tr("Accept")}</button>
										<button class="small" onclick={() => run(() => api.post(`/divisions/${d.id}/teams/${t.teamId}`, { action: 'decline' }))}>{tr("Decline")}</button>
									{:else}<span class="badge warn">{tr("Waiting")}</span>{/if}
								{:else if t.status === 'declined'}<span class="badge">{tr("Declined")}</span>{/if}
								{#if t.mine && !d.scheduled}<button class="small ghost" onclick={() => run(() => api.del(`/divisions/${d.id}/teams/${t.teamId}`))}>{tr("Withdraw")}</button>{/if}
							</div>
						{:else}
							<p class="small muted">{tr("No teams yet.")}</p>
						{/each}
					</div>
					{#if l.registrationOpen && !d.scheduled}
						{@const mine = data.myTeams.filter((t) => t.sport === l.sport && !d.teams.some((x) => x.teamId === t.id))}
						{#if mine.length}
							<div class="row wrap"><span class="small">{tr("Enter your team:")}</span>{#each mine as t (t.id)}<button class="small" onclick={() => run(() => api.post(`/divisions/${d.id}/teams`, { teamId: t.id }))}>{t.name}</button>{/each}</div>
						{/if}
					{/if}
					{#if scheduling?.divisionId === d.id}
						<form class="stack sched" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.post(`/divisions/${d.id}/schedule`, { ...scheduling, firstGameAt: fromLocalInput(scheduling!.firstGameAt), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }), (scheduling = null))))}>
							<div class="grid-2">
								<label class="field">{tr("First game")} <input type="datetime-local" bind:value={scheduling.firstGameAt} required /></label>
								<label class="field">{tr("Game length (min)")} <input type="number" min="15" bind:value={scheduling.gameMinutes} /></label>
								<label class="field">{tr("Days between rounds")} <input type="number" min="0" bind:value={scheduling.daysBetweenRounds} /></label>
								<label class="field">{tr("Venue")} <input bind:value={scheduling.locationName} placeholder={tr("Recreation Center Gym")} /></label>
								<label class="field">{tr("Address")} <input bind:value={scheduling.address} /></label>
							</div>
							<p class="small muted">{(d.format === 'single_elim' ? tr("Games go on each team's schedule and families are notified. Top seeds get byes when the count isn’t a power of two; winners move on automatically.") : tr("Games go on each team's schedule and families are notified. Everyone plays everyone once."))}</p>
							<div class="row"><button class="primary small">{tr("Create")}</button><button type="button" class="small ghost" onclick={() => (scheduling = null)}>{tr("Cancel")}</button></div>
						</form>
					{/if}
					{#if d.scheduled}
						<div class="bracket">
							{#each rounds(d) as r (r.round)}
								<div class="round">
									<span class="kick">{r.matches[0].roundName}</span>
									{#each r.matches as m (m.id)}
										<div class="match" class:final={m.status === 'final'}>
											{#each ['home', 'away'] as const as side}
												<div class="row side" class:won={m.winnerTeamId && m.winnerTeamId === m[side].teamId}>
													{#if m[side].color}<span class="dot" style="background:{m[side].color}"></span>{/if}
													<span class="grow">{label(m, side)}</span><span class="bold">{m[side].score ?? ''}</span>
												</div>
											{/each}
											{#if m.startsAt && m.home.teamId && m.away.teamId}<span class="small muted">{dateTime(m.startsAt)}{m.locationName ? ` · ${m.locationName}` : ''}</span>{/if}
											{#each m.refs as x (x.id)}
												<div class="row small"><Icon name="whistle" size={12} /><span class="grow">{x.name}{x.status === 'requested' ? ` ${tr("(asked)")}` : ''}</span>
													{#if canRefs}<button class="small ghost" onclick={() => confirm(tr("Take {0} off this game?", [x.name])) && run(() => api.del(`/refs/assignments/${x.id}`))}>{tr("Remove")}</button>{/if}
												</div>
											{/each}
											{#if m.home.teamId && m.away.teamId && (l.canManage || canRefs)}
												<div class="row wrap">
													{#if l.canManage}<button class="small ghost" onclick={() => (scoring = { id: m.id, home: String(m.home.score ?? ''), away: String(m.away.score ?? '') })}>{tr("Score")}</button>{/if}
													{#if l.canManage && m.status !== 'final' && m.startsAt}<button class="small ghost" onclick={() => (moving = { id: m.id, when: localInput(m.startsAt!), place: m.locationName ?? '' })}>{tr("Move")}</button>{/if}
													{#if canRefs}<button class="small ghost" onclick={() => (refFor = refFor === m.id ? null : m.id)}>{tr("Refs")}</button>{/if}
												</div>
											{/if}
											{#if scoring?.id === m.id}
												<form class="row" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.post(`/matches/${m.id}/score`, { homeScore: Number(scoring!.home), awayScore: Number(scoring!.away) }), (scoring = null))))}>
													<input type="number" min="0" bind:value={scoring.home} style="width:60px" aria-label={tr("{0} score", [label(m, 'home')])} />
													<input type="number" min="0" bind:value={scoring.away} style="width:60px" aria-label={tr("{0} score", [label(m, 'away')])} />
													<button class="small primary">{tr("Save")}</button>
												</form>
											{/if}
											{#if moving?.id === m.id}
												<form class="row wrap" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.patch(`/matches/${m.id}`, { startsAt: new Date(moving!.when).toISOString(), locationName: moving!.place }), (moving = null))))}>
													<input type="datetime-local" bind:value={moving.when} aria-label={tr("New time")} required />
													<input bind:value={moving.place} placeholder={tr("Venue")} aria-label={tr("Venue")} style="max-width:180px" />
													<button class="small primary">{tr("Move game")}</button>
													<button type="button" class="small ghost" onclick={() => (moving = null)}>{tr("Cancel")}</button>
												</form>
											{/if}
											{#if refFor === m.id}
												<div class="stack">
													{#each data.refs.filter((x) => x.sports.includes(l.sport) && !m.refs.some((y) => y.userId === x.userId)) as x (x.userId)}
														<div class="row small"><span class="grow">{x.name} <span class="muted">{x.city ?? ''}</span></span>
															<button class="small" onclick={() => run(() => api.post('/refs/assignments', { matchId: m.id, refUserId: x.userId, mode: 'assign' }))}>{tr("Assign")}</button>
															<button class="small ghost" onclick={() => run(() => api.post('/refs/assignments', { matchId: m.id, refUserId: x.userId, mode: 'request' }))}>{tr("Ask")}</button>
														</div>
													{:else}<span class="small muted">{tr("No other refs for {0}.", [sport(l.sport).label])}</span>{/each}
												</div>
											{/if}
										</div>
									{/each}
								</div>
							{/each}
						</div>
					{/if}
				</article>
			{:else}
				<p class="small muted">{tr("No divisions yet.")}</p>
			{/each}
		</section>
	{:else}
		<div class="card empty">{tr("No leagues yet.")}</div>
	{/each}

	{#if o.canManage}
		<section class="card pad stack">
			<h2>{tr("Staff")}</h2>
			{#each o.staff as s (s.userId + s.role)}
				<div class="row"><span class="grow">{s.name}</span><span class="badge brand">{tr(ROLE[s.role] ?? s.role)}</span>
					{#if o.roles.includes('admin')}<button class="small ghost" onclick={() => confirm(tr("Remove {0} as {1}?", [s.name, tr(ROLE[s.role] ?? s.role)])) && run(() => api.del(`/orgs/${o.id}/staff?userId=${encodeURIComponent(s.userId)}&role=${encodeURIComponent(s.role)}`))}>{tr("Remove")}</button>{/if}
				</div>
			{/each}
			{#if o.roles.includes('admin')}
				<form class="row wrap" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.post(`/orgs/${o.id}/staff`, { email: staffEmail, role: staffRole }), (staffEmail = ''))))}>
					<input bind:value={staffEmail} type="email" placeholder={tr("Their email")} style="max-width:240px" />
					<select bind:value={staffRole} style="width:auto"><option value="admin">{tr("Admin")}</option><option value="scheduler">{tr("Scheduler")}</option><option value="ref_coordinator">{tr("Ref coordinator")}</option><option value="ticketing">{tr("Ticketing")}</option><option value="scanner">{tr("Ticket scanner")}</option></select>
					<button class="small">{tr("Add")}</button>
				</form>
			{/if}
		</section>
	{/if}
</div>

<style>
	.kick { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .78rem; color: var(--accent); }
	.teams { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 6px 16px; }
	.team { border-left: 4px solid var(--c); padding-left: 8px; }
	.sched { border-top: 1px solid var(--border); padding-top: 10px; }
	.bracket { display: flex; gap: 16px; overflow-x: auto; padding-bottom: 6px; }
	.round { display: flex; flex-direction: column; gap: 10px; justify-content: space-around; min-width: 230px; }
	.match { border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 8px; display: flex; flex-direction: column; gap: 4px; background: var(--surface); }
	.match.final { border-color: var(--rule); }
	.side { gap: 6px; }
	.side.won { font-weight: 700; }
	.venues { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
	.venue { gap: 2px; color: inherit; text-decoration: none; }
	.venue:hover { border-color: var(--rule); }
	.dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
</style>
