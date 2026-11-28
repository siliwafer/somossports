<script lang="ts">
	import { tr, trv, familyName } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import Subbing from '#lib/components/Subbing.svelte';
	import PlayerProfile from '#lib/components/PlayerProfile.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { SPORTS, LEVELS, GENDERS, sport } from '#lib/sports.ts';
	import type { Team, Today } from '#lib/types.ts';
	import { onMount } from 'svelte';

	/** RSVPs, payments, forms and requests waiting on you (they're answered on Today). */
	let needsCount = $state(0);
	/** Runs a team, club or league, so can bring data over. */
	let canImport = $state(false);
	onMount(async () => {
		api.get<{ scopes: unknown[] }>('/imports').then((r) => (canImport = r.scopes.length > 0)).catch(() => {});
		const start = new Date();
		start.setHours(0, 0, 0, 0);
		const end = new Date(start.getTime() + 86400000);
		needsCount = (await api.get<Today>(`/today?from=${start.toISOString()}&to=${end.toISOString()}`).catch(() => null))?.needs.length ?? 0;
	});

	let { data } = $props();
	const user = $derived(data.user!);
	/** A kid's or teen's own login: joining teams, payments, subbing and leagues are for their parents. */
	const kidLogin = $derived(!!user.playerId && user.tier !== 'adult');
	let code = $state('');
	let askingCode = $state(false);
	let unreadNotes = $state(0);
	onMount(() => {
		api.get<{ unread: number }>('/notifications').then((n) => (unreadNotes = n.unread)).catch(() => {});
	});
	/** The tile on a team row: its age group ("U12"), else the sport's first letters. */
	const tileText = (t: Team | (typeof data.teams)[number]) => (t.ageGroup?.replace(/\s+/g, '').slice(0, 4) || tr(sport(t.sport).label).slice(0, 2)).toUpperCase();
	let showCreate = $state(false);
	let form = $state({ name: '', sport: 'soccer', otherSport: '', season: '', ageGroup: '', role: 'coach', clubId: '', level: 'rec', gender: 'coed', listed: false, city: '' });
	let error = $state('');

	const accessLabel = { staff: 'You coach', club: 'Club staff', family: 'Family', player: 'You play' } as const;
	const initials = $derived(user.name.split(' ').map((w: string) => w[0]).slice(0, 2).join(''));
	const kidsOn = (ids: string[]) => (data.household?.players ?? []).filter((p) => ids.includes(p.id));

	function join(e: SubmitEvent) {
		e.preventDefault();
		if (code.trim()) goto(`/join/${code.trim().toUpperCase()}`);
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			const { otherSport, ...rest } = form;
			const t = await api.post<Team>('/teams', {
				...rest,
				sport: form.sport === 'other' ? otherSport : form.sport,
				ageGroup: form.ageGroup || null,
				clubId: form.clubId || null,
				city: form.city || null,
				// Times in imported schedules and notifications are read in the team's zone.
				timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
			});
			goto(`/teams/${t.id}`, { refreshAll: true });
		} catch (err) {
			error = errorText(err);
		}
	}
</script>

<svelte:head><title>{tr("Me · Somos Sports")}</title></svelte:head>

<div class="me">
	<header class="page-head">
		<div>
			{#if data.household}<span class="kicker">{familyName(data.household.name)}</span>{/if}
			<h1>{tr("Me")}</h1>
		</div>
	</header>

	<div class="card rows profile">
		<div class="row who stripes">
			<span class="avatar" aria-hidden="true">{initials}</span>
			<div class="grow">
				<div class="name">{user.name}</div>
				<div class="muted ellipsis">{user.email}</div>
			</div>
		</div>
		<a class="row link" href="/notifications"><Icon name="bell" size={20} /><span class="grow">{tr("Notifications")}</span>{#if unreadNotes}<span class="count-dot">{unreadNotes}</span>{/if}<span class="chev"><Icon name="chevron" size={18} /></span></a>
		<a class="row link" href="/today#needs"><span class="blue"><Icon name="alertcircle" size={20} /></span><span class="grow">{tr("Needs you")}</span>{#if needsCount}<span class="count-dot">{needsCount}</span>{:else}<span class="small muted">{tr("All caught up")}</span>{/if}<span class="chev"><Icon name="chevron" size={18} /></span></a>
	</div>

	{#if user.playerId ?? data.roles?.selfPlayerId}
		<section class="stack">
			<div class="section-title">{tr("Your player profile")}</div>
			<div class="card pad"><PlayerProfile playerId={(user.playerId ?? data.roles?.selfPlayerId)!} /></div>
		</section>
	{/if}

	<section class="stack">
		<div class="section-title">{tr("Your teams")} <span class="n">{data.teams.length || ''}</span></div>

		{#if data.teams.length}
			<div class="card rows">
				{#each data.teams as t (t.id)}
					{@const kids = kidsOn(t.myPlayerIds)}
					<a class="row team" href="/teams/{t.id}" style="--k:{kids[0]?.color ?? t.color}">
						<span class="age">{tileText(t)}</span>
						<span class="grow info">
							<span class="tname">{t.name}</span>
							<span class="muted">{tr(sport(t.sport).label)} · {t.season}</span>
							<span class="row tags">
								{#each kids as k (k.id)}<span class="tag" style="--k:{k.color}">{k.firstName}</span>{/each}
								<span class="tag plain">{tr(accessLabel[t.access])}</span>
							</span>
							{#if t.pendingRequests}<span class="small req"><Icon name="hand" size={14} /> {(t.pendingRequests === 1 ? tr("1 request to join") : tr("{0} requests to join", [t.pendingRequests]))}</span>{/if}
						</span>
						<span class="chev"><Icon name="chevron" size={18} /></span>
					</a>
				{/each}
			</div>
		{:else}
			<div class="card empty">{#if kidLogin}{tr("Not on a team yet. Your parent or guardian adds you to teams.")}{:else}{tr("Not on a team yet. Enter your coach's invite code below, or")} <a href="/discover">{tr("find a team")}</a>.{/if}</div>
		{/if}

		{#if !kidLogin}
			{#if askingCode}
				<form class="card pad row wrap" onsubmit={join}>
					<!-- svelte-ignore a11y_autofocus -->
					<input class="grow" style="max-width:240px; text-transform:uppercase" bind:value={code} placeholder={tr("ABC-123")} aria-label={tr("Invite code")} autofocus />
					<button class="primary">{tr("Join")}</button>
					<button type="button" class="ghost" onclick={() => (askingCode = false)}>{tr("Cancel")}</button>
				</form>
			{:else}
				<button class="dashed" onclick={() => (askingCode = true)}><Icon name="plus" size={18} stroke={2.2} /> {tr("Join with an invite code")}</button>
			{/if}
			<div class="row wrap more">
				<a class="btn small" href="/discover"><Icon name="search" size={16} /> {tr("Find a team")}</a>
				{#if user.tier === 'adult'}<button class="small" onclick={() => (showCreate = !showCreate)}><Icon name="plus" size={16} /> {tr("Start a team")}</button>{/if}
			</div>
		{/if}

		{#if showCreate}
			<form class="card pad stack" onsubmit={create}>
				<h3>{tr("New team")}</h3>
				{#if error}<div class="error-box">{error}</div>{/if}
				<div class="grid-2">
					<label class="field">{tr("Team name")} <input bind:value={form.name} required placeholder={tr("Bayside Thunder U12G")} /></label>
					<label class="field">{tr("Sport")}
						<select bind:value={form.sport}>
							{#each SPORTS as s (s.id)}<option value={s.id}>{s.emoji} {tr(s.label)}</option>{/each}
							<option value="other">{tr("Something else…")}</option>
						</select>
					</label>
					{#if form.sport === 'other'}<label class="field">{tr("Which sport?")} <input bind:value={form.otherSport} required /></label>{/if}
					<label class="field">{tr("Season")} <input bind:value={form.season} required placeholder={tr("Fall 2026")} /></label>
					<label class="field">{tr("Ages")} <input bind:value={form.ageGroup} placeholder={tr("U12 or 8–10")} /></label>
					<label class="field">{tr("Level")} <select bind:value={form.level}>{#each LEVELS as l (l.id)}<option value={l.id}>{tr(l.label)}</option>{/each}</select></label>
					<label class="field">{tr("Who plays")} <select bind:value={form.gender}>{#each GENDERS as g (g.id)}<option value={g.id}>{tr(g.label)}</option>{/each}</select></label>
					<label class="field">{tr("Your role")} <select bind:value={form.role}><option value="coach">{tr("Coach")}</option><option value="manager">{tr("Team manager")}</option></select></label>
					{#if data.clubs.length}
						<label class="field">{tr("Club")} <select bind:value={form.clubId}><option value="">{tr("Independent team")}</option>{#each data.clubs as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
					{/if}
				</div>
				<label class="row small"><input type="checkbox" bind:checked={form.listed} style="width:auto" /> {tr("List publicly so families looking for a team can find it")}</label>
				{#if form.listed}<label class="field" style="max-width:320px">{tr("Town or city")} <input bind:value={form.city} placeholder={tr("San Mateo")} /></label>{/if}
				<div class="row"><button class="primary">{tr("Create team")}</button><button type="button" class="ghost" onclick={() => (showCreate = false)}>{tr("Cancel")}</button></div>
				<p class="small muted">{tr("You'll get an invite code to share with families. Team chat, a parents-only thread and an announcements channel are set up for you.")}</p>
			</form>
		{/if}
	</section>

	{#if data.household}
		<section class="stack">
			<div class="row between"><div class="section-title">{familyName(data.household.name)}</div><a class="small" href="/family">{tr("Manage family →")}</a></div>
			<div class="card rows">
				{#each data.household.players as p (p.id)}
					<a class="row link" href="/family#{p.id}" style="--k:{p.color}">
						<span class="initial">{p.firstName[0]}</span>
						<span class="grow"><span class="bold">{p.firstName} {p.lastName}</span><br /><span class="small muted">{p.teams.map((t) => t.name).join(', ') || tr("Not on a team yet")}</span></span>
						<span class="small muted">{tr("Age {0}", [p.age])}</span>
					</a>
				{:else}
					<p class="pad small muted">{tr("No kids added yet.")} <a href="/family">{tr("Add a player")}</a>.</p>
				{/each}
				<a class="row link" href="/family"><Icon name="family" size={20} /><span class="grow">{tr("Parents & guardians")}</span><span class="small muted">{data.household.guardians.length}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>
			</div>
		</section>
	{/if}

	{#if data.clubs.length}
		<section class="stack">
			<div class="section-title">{tr("Clubs")}</div>
			<div class="card rows">
				{#each data.clubs as c (c.id)}<a class="row link" href="/club/{c.id}"><Icon name="club" size={20} /><span class="grow bold">{c.name}</span><span class="small muted">{c.roles.map(trv).join(', ')}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>{/each}
			</div>
		</section>
	{/if}

	{#if data.roles && !kidLogin && (user.tier === 'adult' || data.roles.roles.includes('player'))}
		<Subbing roles={data.roles} players={(data.household?.players ?? []).map((p) => ({ id: p.id, firstName: p.firstName, age: p.age }))} />
	{/if}

	<div class="card rows">
		{#if !kidLogin}<a class="row link" href="/payments"><Icon name="money" size={20} /><span class="grow">{tr("Payments")}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>{/if}
		{#if !kidLogin}<a class="row link" href="/tickets"><Icon name="ticket" size={20} /><span class="grow">{tr("Tickets")}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>{/if}
		{#if data.roles?.orgs?.length}<a class="row link" href="/scan"><Icon name="check" size={20} /><span class="grow">{tr("Scan tickets")}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>{/if}
		<a class="row link" href="/u/{user.id}"><Icon name="video" size={20} /><span class="grow">{tr("My highlights")}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>
		<a class="row link" href="/refs"><Icon name="whistle" size={20} /><span class="grow">{tr("Refereeing")}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>
		{#if !kidLogin}<a class="row link" href="/orgs"><Icon name="trophy" size={20} /><span class="grow">{tr("Leagues and organizations")}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>{/if}
		{#if canImport}<a class="row link" href="/import"><Icon name="upload" size={20} /><span class="grow">{tr("Bring your data")}<br /><span class="small muted">{tr("Move rosters, schedules and forms over from another app or a spreadsheet")}</span></span><span class="chev"><Icon name="chevron" size={18} /></span></a>{/if}
	</div>

	<div class="card rows">
		<a class="row link" href="/calendar"><Icon name="sync" size={20} /><span class="grow">{tr("Calendar sync")}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>
		<a class="row link" href="/welcome"><Icon name="me" size={20} /><span class="grow">{tr("What you do here")}</span><span class="small muted ellipsis roles">{data.roles?.roles.map(trv).join(', ')}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>
		<a class="row link" href="/settings"><Icon name="settings" size={20} /><span class="grow">{tr("Settings")}</span><span class="chev"><Icon name="chevron" size={18} /></span></a>
	</div>
</div>

<style>
	.me { display: flex; flex-direction: column; gap: 22px; max-width: 720px; }
	.who { gap: 14px; padding: 16px; border-radius: var(--radius) var(--radius) 0 0; }
	.avatar {
		width: 56px; height: 56px; border-radius: 14px; flex: none; display: grid; place-items: center;
		background: var(--brand); color: #fff;
		font-family: var(--display); font-weight: 800; font-style: italic; font-size: 1.75rem; letter-spacing: -.01em;
	}
	.name { font-weight: 600; font-size: 1.3rem; line-height: 1.2; }
	.link { padding: 15px 16px; gap: 14px; color: var(--text); font-size: 1.05rem; font-weight: 500; }
	.link:hover { text-decoration: none; background: color-mix(in srgb, var(--surface-2) 45%, transparent); }
	.rows > .link:last-child { border-radius: 0 0 var(--radius) var(--radius); }
	.rows > .link:first-child { border-radius: var(--radius) var(--radius) 0 0; }
	.link > :global(.icon) { color: var(--muted); }
	.blue { color: var(--brand-text); display: grid; }
	.roles { max-width: 40%; }

	.team { padding: 14px 16px; gap: 16px; color: var(--text); }
	.team:hover { text-decoration: none; background: color-mix(in srgb, var(--surface-2) 45%, transparent); }
	.rows > .team:first-child { border-radius: var(--radius) var(--radius) 0 0; }
	.rows > .team:last-child { border-radius: 0 0 var(--radius) var(--radius); }
	.age {
		width: 48px; height: 48px; border-radius: 12px; flex: none; display: grid; place-items: center;
		color: var(--k); background: color-mix(in srgb, var(--k) 14%, transparent); border: 1.5px solid color-mix(in srgb, var(--k) 45%, transparent);
		font-family: var(--display); font-weight: 800; font-style: italic; font-size: 1.25rem; letter-spacing: -.02em;
	}
	.info { display: flex; flex-direction: column; gap: 3px; }
	.tname { font-family: var(--display); font-weight: 800; font-style: italic; text-transform: uppercase; font-size: 1.35rem; line-height: 1.05; }
	.info .muted { font-size: .95rem; }
	.tags { gap: 8px; margin-top: 3px; padding-left: 3px; }
	.req { color: var(--brand-text); font-weight: 600; display: inline-flex; align-items: center; gap: 4px; }

	.dashed { width: 100%; background: transparent; border: 1.5px dashed color-mix(in srgb, var(--faint) 60%, transparent); color: var(--brand-text); padding: 16px; font-size: 1.1rem; letter-spacing: .1em; border-radius: var(--radius); }
	.dashed:hover { border-color: var(--brand); }
	.more { gap: 8px; }
	.initial { width: 36px; height: 36px; border-radius: 10px; color: var(--k); background: color-mix(in srgb, var(--k) 16%, transparent); display: grid; place-items: center; font-family: var(--display); font-weight: 800; font-style: italic; font-size: 1.2rem; flex: none; }
</style>
