<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import DivisionTools from '#lib/components/DivisionTools.svelte';
	import { api, errorText } from '#lib/client/api.ts';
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
	let refFor = $state<string | null>(null);
	let staffEmail = $state('');
	let staffRole = $state('scheduler');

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
	const label = (m: Match, side: 'home' | 'away') => m[side].name ?? (m.status === 'final' && !m[side].teamId ? 'Bye' : 'TBD');
</script>

<svelte:head><title>{o.name} · TeamLedger</title></svelte:head>

<div class="stack" style="gap:18px">
	<a href="/orgs" class="back">← Organizations</a>
	<div class="page-head" style="flex-direction:column; align-items:flex-start; gap:6px">
		<h1>{o.name}</h1>
		<p class="muted">{o.city ?? ''}{o.about ? ` · ${o.about}` : ''}</p>
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}

	{#if o.isAdmin}
		<div class="card pad row wrap">
			<span class="grow"><span class="bold">Public league page</span><br /><span class="small muted">{o.public && o.slug ? 'Schedules, brackets and standings anyone can see. Team names only: no players or addresses.' : 'Publish schedules, brackets and standings for your website.'}</span></span>
			{#if o.public && o.slug}
				<a class="btn small" href="/l/{o.slug}" target="_blank">/l/{o.slug} ↗</a>
				<button class="small ghost" onclick={() => navigator.clipboard?.writeText(`${location.origin}/l/${o.slug}`)}>Copy link</button>
				<button class="small ghost" onclick={() => run(() => api.put(`/orgs/${o.id}/public`, { public: false }))}>Unpublish</button>
			{:else}
				<button class="small primary" onclick={() => run(() => api.put(`/orgs/${o.id}/public`, { public: true }))}>Publish</button>
			{/if}
		</div>
	{/if}

	{#if o.canManage}
		<div class="row wrap">
			<button class="small" onclick={() => (newLeague = { name: '', sport: 'soccer', season: '' })}><Icon name="plus" size={16} /> New league</button>
		</div>
		{#if newLeague}
			<form class="card pad stack" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.post(`/orgs/${o.id}/leagues`, newLeague), (newLeague = null))))}>
				<div class="grid-2">
					<label class="field">League name <input bind:value={newLeague.name} required placeholder="Spring Rec Soccer" /></label>
					<label class="field">Sport <select bind:value={newLeague.sport}>{#each SPORTS as s (s.id)}<option value={s.id}>{s.emoji} {s.label}</option>{/each}</select></label>
					<label class="field">Season <input bind:value={newLeague.season} required placeholder="Spring 2027" /></label>
				</div>
				<div class="row"><button class="primary small">Create league</button><button type="button" class="small ghost" onclick={() => (newLeague = null)}>Cancel</button></div>
			</form>
		{/if}
	{/if}

	{#each o.leagues as l (l.id)}
		<section class="stack" id={l.id}>
			<div class="row between wrap">
				<h2>{sport(l.sport).emoji} {l.name} <span class="small muted">{l.season}</span></h2>
				<div class="row">
					<span class="badge {l.registrationOpen ? 'ok' : ''}">{l.registrationOpen ? 'Taking teams' : 'Registration closed'}</span>
					{#if l.canManage}
						<button class="small" onclick={() => run(() => api.patch(`/leagues/${l.id}`, { registrationOpen: !l.registrationOpen }))}>{l.registrationOpen ? 'Close registration' : 'Open registration'}</button>
						<button class="small" onclick={() => (newDiv = { leagueId: l.id, name: '', ageGroup: '', gender: 'coed', format: 'single_elim', maxTeams: '' })}>+ Division</button>
						{#if o.isAdmin}<button class="small" title="Every player in this league signs it" onclick={() => run(() => api.post(`/leagues/${l.id}/forms`, { kind: 'waiver', title: `${l.name} waiver` }))}>+ League waiver</button>{/if}
					{/if}
				</div>
			</div>
			{#if newDiv?.leagueId === l.id}
				<form class="card pad stack" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.post(`/leagues/${l.id}/divisions`, { ...newDiv, maxTeams: Number(newDiv!.maxTeams) || null }), (newDiv = null))))}>
					<div class="grid-2">
						<label class="field">Division name <input bind:value={newDiv.name} required placeholder="U10 Coed" /></label>
						<label class="field">Ages <input bind:value={newDiv.ageGroup} placeholder="U10" /></label>
						<label class="field">Who plays <select bind:value={newDiv.gender}>{#each Object.entries(GENDER) as [k, v]}<option value={k}>{v}</option>{/each}</select></label>
						<label class="field">Format <select bind:value={newDiv.format}><option value="single_elim">Bracket (single elimination)</option><option value="round_robin">Round robin</option></select></label>
						<label class="field">Most teams <input type="number" min="2" bind:value={newDiv.maxTeams} placeholder="No limit" /></label>
					</div>
					<div class="row"><button class="primary small">Add division</button><button type="button" class="small ghost" onclick={() => (newDiv = null)}>Cancel</button></div>
				</form>
			{/if}

			{#each l.divisions as d (d.id)}
				{@const accepted = d.teams.filter((t) => t.status === 'accepted')}
				<article class="card pad stack">
					<div class="row between wrap" id={d.id}>
						<h3>{d.name} <span class="small muted">{GENDER[d.gender]}{d.ageGroup ? ` · ${d.ageGroup}` : ''} · {d.format === 'single_elim' ? 'Bracket' : 'Round robin'} · {accepted.length}{d.maxTeams ? `/${d.maxTeams}` : ''} teams</span></h3>
						{#if l.canManage && !d.scheduled && accepted.length >= 2}
							<button class="small primary" onclick={() => (scheduling = { divisionId: d.id, firstGameAt: '', gameMinutes: 60, daysBetweenRounds: 7, locationName: '', address: '' })}>Make the {d.format === 'single_elim' ? 'bracket' : 'schedule'}</button>
						{/if}
					</div>
					<DivisionTools {d} manage={l.canManage} admin={o.isAdmin} />
					<div class="teams">
						{#each d.teams as t (t.teamId)}
							<div class="row team" style="--c:{t.color}">
								<span class="grow">{t.seed ? `${t.seed}. ` : ''}<span class="bold">{t.name}</span>{#if d.scheduled} <span class="small muted">{t.wins}–{t.losses}{t.ties ? `–${t.ties}` : ''}</span>{/if}</span>
								{#if t.status === 'pending'}
									{#if l.canManage}
										<button class="small primary" onclick={() => run(() => api.post(`/divisions/${d.id}/teams/${t.teamId}`, { action: 'accept' }))}>Accept</button>
										<button class="small" onclick={() => run(() => api.post(`/divisions/${d.id}/teams/${t.teamId}`, { action: 'decline' }))}>Decline</button>
									{:else}<span class="badge warn">Waiting</span>{/if}
								{:else if t.status === 'declined'}<span class="badge">Declined</span>{/if}
								{#if t.mine && !d.scheduled}<button class="small ghost" onclick={() => run(() => api.del(`/divisions/${d.id}/teams/${t.teamId}`))}>Withdraw</button>{/if}
							</div>
						{:else}
							<p class="small muted">No teams yet.</p>
						{/each}
					</div>
					{#if l.registrationOpen && !d.scheduled}
						{@const mine = data.myTeams.filter((t) => t.sport === l.sport && !d.teams.some((x) => x.teamId === t.id))}
						{#if mine.length}
							<div class="row wrap"><span class="small">Enter your team:</span>{#each mine as t (t.id)}<button class="small" onclick={() => run(() => api.post(`/divisions/${d.id}/teams`, { teamId: t.id }))}>{t.name}</button>{/each}</div>
						{/if}
					{/if}
					{#if scheduling?.divisionId === d.id}
						<form class="stack sched" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.post(`/divisions/${d.id}/schedule`, { ...scheduling, firstGameAt: fromLocalInput(scheduling!.firstGameAt) }), (scheduling = null))))}>
							<div class="grid-2">
								<label class="field">First game <input type="datetime-local" bind:value={scheduling.firstGameAt} required /></label>
								<label class="field">Game length (min) <input type="number" min="15" bind:value={scheduling.gameMinutes} /></label>
								<label class="field">Days between rounds <input type="number" min="0" bind:value={scheduling.daysBetweenRounds} /></label>
								<label class="field">Venue <input bind:value={scheduling.locationName} placeholder="Recreation Center Gym" /></label>
								<label class="field">Address <input bind:value={scheduling.address} /></label>
							</div>
							<p class="small muted">Games go on each team's schedule and families are notified. {d.format === 'single_elim' ? 'Top seeds get byes when the count isn’t a power of two; winners move on automatically.' : 'Everyone plays everyone once.'}</p>
							<div class="row"><button class="primary small">Make it</button><button type="button" class="small ghost" onclick={() => (scheduling = null)}>Cancel</button></div>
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
											{#if m.refs.length}<span class="small"><Icon name="whistle" size={12} /> {m.refs.map((x) => `${x.name}${x.status === 'requested' ? ' (asked)' : ''}`).join(', ')}</span>{/if}
											{#if m.home.teamId && m.away.teamId && (l.canManage || canRefs)}
												<div class="row wrap">
													{#if l.canManage}<button class="small ghost" onclick={() => (scoring = { id: m.id, home: String(m.home.score ?? ''), away: String(m.away.score ?? '') })}>Score</button>{/if}
													{#if canRefs}<button class="small ghost" onclick={() => (refFor = refFor === m.id ? null : m.id)}>Refs</button>{/if}
												</div>
											{/if}
											{#if scoring?.id === m.id}
												<form class="row" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.post(`/matches/${m.id}/score`, { homeScore: Number(scoring!.home), awayScore: Number(scoring!.away) }), (scoring = null))))}>
													<input type="number" min="0" bind:value={scoring.home} style="width:60px" aria-label="{label(m, 'home')} score" />
													<input type="number" min="0" bind:value={scoring.away} style="width:60px" aria-label="{label(m, 'away')} score" />
													<button class="small primary">Save</button>
												</form>
											{/if}
											{#if refFor === m.id}
												<div class="stack">
													{#each data.refs.filter((x) => x.sports.includes(l.sport) && !m.refs.some((y) => y.userId === x.userId)) as x (x.userId)}
														<div class="row small"><span class="grow">{x.name} <span class="muted">{x.city ?? ''}</span></span>
															<button class="small" onclick={() => run(() => api.post('/refs/assignments', { matchId: m.id, refUserId: x.userId, mode: 'assign' }))}>Assign</button>
															<button class="small ghost" onclick={() => run(() => api.post('/refs/assignments', { matchId: m.id, refUserId: x.userId, mode: 'request' }))}>Ask</button>
														</div>
													{:else}<span class="small muted">No other refs for {sport(l.sport).label}.</span>{/each}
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
				<p class="small muted">No divisions yet.</p>
			{/each}
		</section>
	{:else}
		<div class="card empty">No leagues yet.</div>
	{/each}

	{#if o.canManage}
		<section class="card pad stack">
			<h2>Staff</h2>
			{#each o.staff as s (s.userId + s.role)}<div class="row"><span class="grow">{s.name}</span><span class="badge brand">{s.role.replace('_', ' ')}</span></div>{/each}
			{#if o.roles.includes('admin')}
				<form class="row wrap" onsubmit={(e) => (e.preventDefault(), run(async () => (await api.post(`/orgs/${o.id}/staff`, { email: staffEmail, role: staffRole }), (staffEmail = ''))))}>
					<input bind:value={staffEmail} type="email" placeholder="Their email" style="max-width:240px" />
					<select bind:value={staffRole} style="width:auto"><option value="admin">Admin</option><option value="scheduler">Scheduler</option><option value="ref_coordinator">Ref coordinator</option></select>
					<button class="small">Add</button>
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
	.dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
</style>
