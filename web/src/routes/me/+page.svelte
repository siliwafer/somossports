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
	let code = $state('');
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
				city: form.city || null
			});
			goto(`/teams/${t.id}`, { refreshAll: true });
		} catch (err) {
			error = errorText(err);
		}
	}
</script>

<svelte:head><title>{tr("Me · TeamLedger")}</title></svelte:head>

<div class="stack" style="gap:18px; max-width:900px">
	<div class="card pad row profile">
		<span class="avatar" aria-hidden="true">{initials}</span>
		<div class="grow">
			<h1>{user.name}</h1>
			<p class="muted small">{user.email}{data.household ? ` · ${familyName(data.household.name)}` : ''}</p>
		</div>
		<div class="row wrap" style="gap:6px; justify-content:flex-end">
			<a class="btn small" href="/notifications"><Icon name="bell" size={16} /> {tr("Notifications")}</a>
			<a class="btn small" href="/today#needs"><Icon name="alert" size={16} /> {tr("Needs you")}{#if needsCount}<span class="pill">{needsCount}</span>{/if}</a>
		</div>
	</div>

	{#if user.playerId ?? data.roles?.selfPlayerId}
		<section class="card pad stack">
			<h2>{tr("Your player profile")}</h2>
			<PlayerProfile playerId={(user.playerId ?? data.roles?.selfPlayerId)!} />
		</section>
	{/if}

	<section class="stack">
		<div class="row between wrap">
			<h2>{tr("Your teams")} <span class="faint small">{data.teams.length || ''}</span></h2>
			<div class="row">
				<a class="btn small" href="/discover"><Icon name="search" size={16} /> {tr("Find a team")}</a>
				{#if user.tier === 'adult'}<button class="small" onclick={() => (showCreate = !showCreate)}><Icon name="plus" size={16} /> {tr("Start a team")}</button>{/if}
			</div>
		</div>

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

		<div class="teams">
			{#each data.teams as t (t.id)}
				<a class="card pad team" href="/teams/{t.id}" style="--c:{t.color}">
					<div class="row between">
						<span class="kick">{sport(t.sport).emoji} {tr(sport(t.sport).label)}{t.ageGroup ? ` · ${t.ageGroup}` : ''}</span>
						<span class="badge {t.access === 'staff' ? 'accent' : 'brand'}">{tr(accessLabel[t.access])}</span>
					</div>
					<h3>{t.name}</h3>
					<p class="small muted">{t.season}{t.clubName ? ` · ${t.clubName}` : ''}</p>
					{#if kidsOn(t.myPlayerIds).length}
						<div class="row small">{#each kidsOn(t.myPlayerIds) as k (k.id)}<span class="row" style="gap:5px"><span class="dot" style="background:{k.color}"></span>{k.firstName}</span>{/each}</div>
					{/if}
					{#if t.pendingRequests}<span class="small req"><Icon name="hand" size={14} /> {(t.pendingRequests === 1 ? tr("1 request to join") : tr("{0} requests to join", [t.pendingRequests]))}</span>{/if}
				</a>
			{:else}
				<div class="card empty">{tr("Not on a team yet. Enter your coach's invite code below, or")} <a href="/discover">{tr("find a team")}</a>.</div>
			{/each}
		</div>

		<form class="card pad row wrap" onsubmit={join}>
			<span class="bold">{tr("Have an invite code?")}</span>
			<input class="grow" style="max-width:200px; text-transform:uppercase" bind:value={code} placeholder={tr("ABC-123")} aria-label={tr("Invite code")} />
			<button>{tr("Join")}</button>
		</form>
	</section>

	{#if data.household}
		<section class="stack">
			<div class="row between"><h2>{familyName(data.household.name)}</h2><a class="small" href="/family">{tr("Manage family →")}</a></div>
			<div class="card">
				{#each data.household.players as p (p.id)}
					<a class="kid row" href="/family#{p.id}">
						<span class="initial" style="background:{p.color}">{p.firstName[0]}</span>
						<span class="grow"><span class="bold">{p.firstName} {p.lastName}</span><br /><span class="small muted">{p.teams.map((t) => t.name).join(', ') || tr("Not on a team yet")}</span></span>
						<span class="small muted">{tr("Age {0}", [p.age])}</span>
					</a>
				{:else}
					<p class="pad small muted">{tr("No kids added yet.")} <a href="/family">{tr("Add a player")}</a>.</p>
				{/each}
				<a class="kid row" href="/family"><Icon name="family" size={18} /><span class="grow">{tr("Parents & guardians")}</span><span class="small muted">{data.household.guardians.length}</span></a>
			</div>
		</section>
	{/if}

	{#if data.clubs.length}
		<section class="stack">
			<h2>{tr("Clubs")}</h2>
			<div class="card">
				{#each data.clubs as c (c.id)}<a class="kid row" href="/club/{c.id}"><Icon name="club" size={18} /><span class="grow bold">{c.name}</span><span class="small muted">{c.roles.map(trv).join(', ')}</span></a>{/each}
			</div>
		</section>
	{/if}

	{#if data.roles && (user.tier === 'adult' || data.roles.roles.includes('player'))}
		<Subbing roles={data.roles} players={(data.household?.players ?? []).map((p) => ({ id: p.id, firstName: p.firstName, age: p.age }))} />
	{/if}

	<div class="card">
		<a class="kid row" href="/payments"><Icon name="money" size={18} /><span class="grow">{tr("Payments")}</span><span class="faint">›</span></a>
		<a class="kid row" href="/u/{user.id}"><Icon name="video" size={18} /><span class="grow">{tr("My highlights")}</span><span class="faint">›</span></a>
		<a class="kid row" href="/refs"><Icon name="whistle" size={18} /><span class="grow">{tr("Refereeing")}</span><span class="faint">›</span></a>
		<a class="kid row" href="/orgs"><Icon name="trophy" size={18} /><span class="grow">{tr("Leagues and organizations")}</span><span class="faint">›</span></a>
		{#if canImport}<a class="kid row" href="/import"><Icon name="upload" size={18} /><span class="grow">{tr("Bring your data")}<br /><span class="small muted">{tr("Move rosters, schedules and forms over from another app or a spreadsheet")}</span></span><span class="faint">›</span></a>{/if}
	</div>

	<div class="card">
		<a class="kid row" href="/calendar"><Icon name="sync" size={18} /><span class="grow">{tr("Calendar sync")}</span><span class="faint">›</span></a>
		<a class="kid row" href="/welcome"><Icon name="me" size={18} /><span class="grow">{tr("What you do here")}</span><span class="small muted">{data.roles?.roles.map(trv).join(', ')}</span><span class="faint">›</span></a>
		<a class="kid row" href="/settings"><Icon name="settings" size={18} /><span class="grow">{tr("Settings")}</span><span class="faint">›</span></a>
	</div>
</div>

<style>
	.profile { gap: 14px; }
	.profile h1 { font-size: 1.8rem; }
	.avatar { width: 56px; height: 56px; border-radius: 50%; background: var(--brand); color: var(--brand-ink); display: grid; place-items: center; font-family: var(--display); font-weight: 700; font-size: 1.4rem; flex: none; }
	.teams { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
	.team { display: flex; flex-direction: column; gap: 6px; color: var(--text); border-top: 4px solid var(--c); }
	.team:hover { text-decoration: none; border-color: var(--c); }
	.kick { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .8rem; color: var(--accent); }
	.req { color: var(--accent); font-weight: 600; display: inline-flex; align-items: center; gap: 4px; }
	.dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
	.kid { padding: 12px 16px; border-bottom: 1px solid var(--border); color: var(--text); gap: 12px; }
	.kid:last-child { border-bottom: none; }
	.kid:hover { text-decoration: none; background: var(--surface-2); }
	.initial { width: 34px; height: 34px; border-radius: 50%; color: #fff; display: grid; place-items: center; font-weight: 700; flex: none; }
	.pill { background: var(--accent, #f0521c); color: #fff; border-radius: 999px; padding: 0 7px; font-size: .75rem; font-weight: 700; margin-left: 4px; }
</style>
