<script lang="ts">
	import { tr, trv } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import OpenLeagues from '#lib/components/OpenLeagues.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { LEVELS, sport } from '#lib/sports.ts';
	import type { DiscoverTeam, Household, SubRequest } from '#lib/types.ts';
	import { shortDate, time } from '#lib/format.ts';

	let { data } = $props();
	const user = $derived(data.user!);

	let teams = $state<DiscoverTeam[] | null>(null);
	let sports = $state<{ id: string; label: string; count: number }[]>([]);
	let household = $state<Household | null>(null);
	let q = $state('');
	let sportId = $state('');
	let level = $state('');
	let gender = $state('');
	let error = $state('');
	let open = $state<string | null>(null);
	let chosen = $state<string[]>([]);
	let note = $state('');
	let sending = $state(false);

	async function load() {
		const p = new URLSearchParams();
		if (q.trim()) p.set('q', q.trim());
		if (sportId) p.set('sport', sportId);
		if (level) p.set('level', level);
		if (gender) p.set('gender', gender);
		try {
			const r = await api.get<{ teams: DiscoverTeam[]; sports: typeof sports }>(`/discover?${p}`);
			teams = r.teams;
			if (!sportId && !level && !gender && !q.trim()) sports = r.sports;
			error = '';
		} catch (e) {
			error = errorText(e);
		}
	}

	let subs = $state<SubRequest[]>([]);
	let subOpen = $state<string | null>(null);
	let subPick = $state<string[]>([]);
	let subNote = $state('');
	const loadSubs = async () => (subs = await api.get<SubRequest[]>('/subs?days=7').catch(() => []));
	async function offer(r: SubRequest) {
		try {
			await api.post(`/subs/${r.id}/offers`, { playerIds: user.isGuardian ? subPick : undefined, message: subNote || null });
			subOpen = null;
			subNote = '';
			await loadSubs();
		} catch (e) {
			error = errorText(e);
		}
	}
	async function withdrawSub(offerId: string) {
		await api.del(`/subs/offers/${offerId}`).catch((e) => (error = errorText(e)));
		await loadSubs();
	}

	onMount(async () => {
		loadSubs();
		if (user.householdId) household = await api.get<Household>('/household').catch(() => null);
	});

	// Reload when a filter changes; wait for typing to settle.
	$effect(() => {
		const key = [q, sportId, level, gender].join('|');
		const t = setTimeout(load, q ? 300 : 0);
		return () => {
			void key;
			clearTimeout(t);
		};
	});

	const kids = $derived(household?.players ?? []);
	const facts = (t: DiscoverTeam) => [LEVELS.find((l) => l.id === t.level)?.label, t.ageGroup, t.gender && t.gender[0].toUpperCase() + t.gender.slice(1)].filter(Boolean).join(' · ');
	const pending = (t: DiscoverTeam, pid: string) => t.requests.some((r) => r.playerId === pid && r.status === 'pending');
	const eligible = (t: DiscoverTeam) => kids.filter((k) => !t.myPlayerIds.includes(k.id) && !pending(t, k.id));

	function standing(t: DiscoverTeam) {
		const on = kids.filter((k) => t.myPlayerIds.includes(k.id)).map((k) => k.firstName);
		if (on.length) return { text: (on.length === 1 ? tr("{0} plays here", [on.join(' & ')]) : tr("{0} play here", [on.join(' & ')])), cls: 'ok' };
		const asked = kids.filter((k) => pending(t, k.id)).map((k) => k.firstName);
		if (asked.length) return { text: tr("Asked for {0}", [asked.join(' & ')]), cls: 'accent' };
		return t.recruiting ? { text: tr("Taking new players"), cls: 'ok' } : { text: tr("Full for now"), cls: '' };
	}

	function toggle(t: DiscoverTeam) {
		open = open === t.id ? null : t.id;
		const e = eligible(t);
		chosen = e.length === 1 ? [e[0].id] : [];
		note = '';
	}

	async function ask(t: DiscoverTeam) {
		sending = true;
		try {
			await api.post(`/teams/${t.id}/join`, { playerIds: chosen, message: note || null });
			await load();
		} catch (e) {
			error = errorText(e);
		} finally {
			sending = false;
		}
	}

	async function withdraw(t: DiscoverTeam, pid: string) {
		try {
			await api.del(`/teams/${t.id}/join?playerId=${pid}`);
			await load();
		} catch (e) {
			error = errorText(e);
		}
	}
</script>

<svelte:head><title>{tr("Find a team · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:16px; max-width:900px">
	<a href="/me" class="back">{tr("← Me")}</a>
	<div class="page-head" style="flex-direction:column; align-items:flex-start; gap:8px">
		<h1>{tr("Find a team")}</h1>
		<p class="muted" style="max-width:60ch">{tr("Rec and club teams whose coaches chose to list them, in any sport. You see each team's details, never its players.")}</p>
	</div>

	<div class="stack" style="gap:10px">
		<label class="search"><Icon name="search" size={18} /><input bind:value={q} placeholder={tr("Team, club, town or age")} aria-label={tr("Search teams")} /></label>
		<div class="chips">
			<button class="pill" class:on={!sportId} onclick={() => (sportId = '')}>{tr("All sports")}</button>
			{#each sports as s (s.id)}
				<button class="pill" class:on={sportId === s.id} onclick={() => (sportId = sportId === s.id ? '' : s.id)}><span aria-hidden="true">{sport(s.id).emoji}</span>{tr(s.label)}</button>
			{/each}
		</div>
		<div class="row wrap">
			<select bind:value={level} style="width:auto" aria-label={tr("Level")}>
				<option value="">{tr("Any level")}</option>
				{#each LEVELS as l (l.id)}<option value={l.id}>{tr(l.label)}</option>{/each}
			</select>
			<select bind:value={gender} style="width:auto" aria-label={tr("Who plays")}>
				<option value="">{tr("Anyone")}</option><option value="girls">{tr("Girls (and coed)")}</option><option value="boys">{tr("Boys (and coed)")}</option>
			</select>
		</div>
	</div>

	{#if error}<div class="error-box">{error}</div>{/if}

	<OpenLeagues players={(household?.players ?? []).filter((p) => p.age >= 13 || p.id === data.roles?.selfPlayerId).map((p) => ({ id: p.id, firstName: p.firstName }))} />

	{#if subs.length}
		<section class="stack" id="subs">
			<h2><Icon name="hand" size={20} /> {tr("Subs needed this week")} <span class="faint small">{subs.length}</span></h2>
			{#each subs as r (r.id)}
				{@const mine = r.offers.filter((o) => o.status !== 'withdrawn')}
				<article class="card pad stack listing" style="--c:{r.teamColor}">
					<span class="kick">{tr("{0} {1}{2}{3} · {4} spot{5}{6}", [sport(r.sport).emoji, tr(sport(r.sport).label), r.ageGroup ? ` · ${r.ageGroup}` : '', r.gender ? ` · ${trv(r.gender)}` : '', r.spots - r.filled === 1 ? tr("1 spot") : tr("{0} spots", [r.spots - r.filled]), '', r.position ? ` · ${r.position}` : ''])}</span>
					<span class="name">{r.teamName}</span>
					<span class="small">{shortDate(r.startsAt)}, {time(r.startsAt)} · {r.locationName ?? ''}{r.city ? `, ${r.city}` : ''}</span>
					{#if r.note}<span class="small muted">{r.note}</span>{/if}
					{#each mine as o (o.id)}
						<div class="row small"><span class="bold">{o.playerName}</span><span class="st {o.status === 'accepted' ? 'ok' : 'accent'}">{o.status === 'pending' ? tr("Offered, waiting for the team") : o.status === 'accepted' ? tr("Subbing! It's on your schedule") : tr("Not needed this time")}</span>{#if o.status === 'pending'}<button class="small ghost" onclick={() => withdrawSub(o.id)}>{tr("Withdraw")}</button>{/if}</div>
					{/each}
					{#if !r.canDecide}
						{#if subOpen === r.id}
							<div class="stack ask">
								{#if user.isGuardian}
									<span class="bold">{tr("Who can sub?")}</span>
									<div class="row wrap">
										{#each kids.filter((k) => !r.offers.some((o) => o.playerId === k.id && o.status !== 'withdrawn')) as k (k.id)}
											<label class="pick" class:on={subPick.includes(k.id)}><input type="checkbox" checked={subPick.includes(k.id)} onchange={() => (subPick = subPick.includes(k.id) ? subPick.filter((x) => x !== k.id) : [...subPick, k.id])} /><span class="dot" style="background:{k.color}"></span>{k.firstName} · {k.age}</label>
										{/each}
									</div>
								{/if}
								<textarea bind:value={subNote} rows="2" placeholder={tr("Note to the team (optional)")}></textarea>
								<div class="row"><button class="primary small" disabled={user.isGuardian && !subPick.length} onclick={() => offer(r)}>{tr("Offer to sub")}</button><button class="small ghost" onclick={() => (subOpen = null)}>{tr("Cancel")}</button></div>
							</div>
						{:else}
							<div class="row"><button class="small" onclick={() => ((subOpen = r.id), (subPick = []))}>{tr("Offer to sub")}</button></div>
						{/if}
					{:else}
						<a class="small" href="/events/{r.eventId}">{tr("Your team · review offers ›")}</a>
					{/if}
				</article>
			{/each}
		</section>
	{/if}

	{#if teams === null}
		<p class="muted">{tr("Loading…")}</p>
	{:else}
		<h2>{sportId ? sport(sportId).label : tr("All sports")} <span class="faint small">{teams.length}</span></h2>
		{#each teams as t (t.id)}
			{@const st = standing(t)}
			<article class="card pad stack listing" style="--c:{t.color}">
				<button class="head ghost" onclick={() => toggle(t)} aria-expanded={open === t.id}>
					<span class="icon">{sport(t.sport).emoji}</span>
					<span class="grow">
						<span class="kick">{tr(sport(t.sport).label)} · {facts(t)}</span>
						<span class="name">{t.name}</span>
						<span class="small muted">{[t.city, t.clubName].filter(Boolean).join(' · ')}</span>
						{#if t.about}<span class="about">{t.about}</span>{/if}
						<span class="small bold st {st.cls}">{st.text}</span>
					</span>
					<span class="faint">{open === t.id ? '▴' : '▾'}</span>
				</button>
				{#if open === t.id}
					<div class="more stack">
						<dl>
							<dt>{tr("Season")}</dt><dd>{t.season}</dd>
							{#if t.coaches.length}<dt>{t.coaches.length === 1 ? tr("Coach") : tr("Coaches")}</dt><dd>{t.coaches.join(', ')}</dd>{/if}
							<dt>{tr("Team size")}</dt><dd>{t.rosterCount ? `${t.rosterCount} players` : tr("New this season")}</dd>
							<dt>{tr("Level")}</dt><dd>{LEVELS.find((l) => l.id === t.level)?.hint}</dd>
						</dl>
						{#each kids.filter((k) => pending(t, k.id)) as k (k.id)}
							<div class="row small"><span class="bold">{k.firstName}</span><span class="accent-text">{tr("Waiting for the coach")}</span><button class="small ghost" onclick={() => withdraw(t, k.id)}>{tr("Withdraw")}</button></div>
						{/each}
						{#if !user.isGuardian}
							<p class="small muted">{tr("A parent or guardian can ask for you to join from their Somos Sports account.")}</p>
						{:else if !t.recruiting}
							<p class="small muted">{tr("This team isn't taking new players right now.")}</p>
						{:else if !kids.length}
							<p class="small muted">{tr("Add your child on the")} <a href="/family">{tr("Family page")}</a> {tr("first, then ask to join.")}</p>
						{:else if eligible(t).length}
							<div class="stack ask">
								<span class="bold">{tr("Who wants to join?")}</span>
								<div class="row wrap">
									{#each eligible(t) as k (k.id)}
										<label class="pick" class:on={chosen.includes(k.id)}>
											<input type="checkbox" checked={chosen.includes(k.id)} onchange={() => (chosen = chosen.includes(k.id) ? chosen.filter((c) => c !== k.id) : [...chosen, k.id])} />
											<span class="dot" style="background:{k.color}"></span>{k.firstName} · {k.age}
										</label>
									{/each}
								</div>
								<textarea bind:value={note} rows="2" placeholder={tr("Note to the coach (optional): experience, position, questions…")}></textarea>
								<div class="row"><button class="primary" disabled={!chosen.length || sending} onclick={() => ask(t)}>{tr("Ask to join")}</button></div>
								<p class="small muted">{tr("The coach sees your child's name and age and your note. If they accept, the schedule and team chat appear in Somos Sports.")}</p>
							</div>
						{/if}
					</div>
				{/if}
			</article>
		{:else}
			<div class="card empty">{tr("No teams match. Try another sport or clear the filters.")}</div>
		{/each}
	{/if}
</div>

<style>
	.search { display: flex; align-items: center; gap: 8px; background: var(--surface); border: 1px solid var(--border); border-radius: 999px; padding: 4px 14px; max-width: 460px; }
	.search input { border: none; background: transparent; padding: 6px 0; }
	.search input:focus { outline: none; }
	.chips { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; }
	.pill { border-radius: 999px; white-space: nowrap; gap: 6px; }
	.pill.on { background: var(--brand); color: var(--brand-ink); border-color: var(--brand); }
	.listing { border-left: 5px solid var(--c); }
	.head { display: flex; gap: 14px; align-items: flex-start; text-align: left; padding: 0; width: 100%; white-space: normal; font-weight: 400; color: var(--text); text-transform: none; letter-spacing: normal; font-family: var(--font); font-size: 1rem; background: none; border: none; }
	.head > .grow { display: flex; flex-direction: column; gap: 3px; }
	.icon { font-size: 1.6rem; width: 46px; height: 46px; display: grid; place-items: center; border-radius: 10px; background: color-mix(in srgb, var(--c) 14%, transparent); flex: none; }
	.kick { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .8rem; color: var(--accent); }
	.name { font-family: var(--display); font-weight: 700; font-size: 1.35rem; line-height: 1.15; }
	.about { margin-top: 2px; }
	.st.ok { color: var(--ok); }
	.st.accent, .accent-text { color: var(--accent); }
	dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; }
	dt { color: var(--muted); }
	dd { margin: 0; font-weight: 600; }
	.ask { border-top: 1px solid var(--border); padding-top: 12px; }
	.pick { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border); border-radius: 999px; padding: 6px 12px; cursor: pointer; }
	.pick input { width: auto; }
	.pick.on { border-color: var(--brand); background: var(--brand-soft); }
	.dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
</style>
