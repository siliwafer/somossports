<script lang="ts">
	import { tr, trv } from '#lib/i18n/index.svelte.ts';
	import TeamExtras from '#lib/components/TeamExtras.svelte';
	import Payouts from '#lib/components/Payouts.svelte';
	import TeamTrips from '#lib/components/TeamTrips.svelte';
	import PastGames from '#lib/components/PastGames.svelte';
	import RosterTools from '#lib/components/RosterTools.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import ReportDialog from '#lib/components/ReportDialog.svelte';
	import { page } from '$app/state';
	import { refreshAll } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { shareOrCopy } from '#lib/client/share.ts';
	import { ago, cap, shortDate, time, eventTypeLabel } from '#lib/format.ts';
	import { GENDERS, LEVELS, sport } from '#lib/sports.ts';
	import type { Team } from '#lib/types.ts';

	let { data } = $props();
	const t = $derived(data.team);
	let error = $state('');
	let copied = $state('');

	async function rotate(kind: 'family' | 'staff', role: 'coach' | 'manager' = 'coach') {
		if (!confirm(tr("Make a new code? The old one will stop working."))) return;
		try {
			await api.post<Team>(`/teams/${t.id}/invites`, { kind, role });
			refreshAll();
		} catch (e) {
			error = errorText(e);
		}
	}

	async function copy(code: string) {
		const url = `${page.url.origin}/join/${code}`;
		if ((await shareOrCopy({ title: tr("Join {0} on Somos Sports", [t.name]), url })) !== 'copied') return;
		copied = code;
		setTimeout(() => (copied = ''), 1500);
	}

	let listing = $state({ listed: false, recruiting: true, level: 'rec', gender: 'coed', city: '', about: '', timezone: 'America/Los_Angeles', publicClips: false });
	/** Where the team plays: imported schedules and notification times are read in this zone. */
	const ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu', 'America/Puerto_Rico', 'America/Toronto', 'America/Vancouver', 'America/Mexico_City', 'Europe/London', 'Europe/Madrid', 'Asia/Shanghai'];
	const zoneLabel = (z: string) => `${z.split('/').pop()!.replaceAll('_', ' ')} (${new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'short' }).formatToParts().find((p) => p.type === 'timeZoneName')?.value ?? ''})`;
	let editingListing = $state(false);
	$effect(() => {
		listing = { listed: t.listed, recruiting: t.recruiting, level: t.level, gender: t.gender ?? 'coed', city: t.city ?? '', about: t.about ?? '', timezone: t.timezone, publicClips: !!t.publicClips };
	});

	async function removeStaff(s: { userId: string; name: string }) {
		const self = s.userId === data.user?.id;
		if (!confirm(self ? tr('Leave {0}? You’ll no longer coach it.', [t.name]) : tr('Take {0} off the staff?', [s.name]))) return;
		try {
			await api.del(`/teams/${t.id}/staff/${s.userId}`);
			if (self) location.href = '/me';
			else refreshAll();
		} catch (err) {
			error = errorText(err);
		}
	}

	async function saveListing(e: SubmitEvent) {
		e.preventDefault();
		try {
			await api.patch(`/teams/${t.id}`, { ...listing, city: listing.city || null, about: listing.about || null });
			editingListing = false;
			refreshAll();
		} catch (err) {
			error = errorText(err);
		}
	}

	async function decide(requestId: string, action: 'accept' | 'decline') {
		try {
			await api.post(`/teams/${t.id}/requests/${requestId}`, { action });
			refreshAll();
		} catch (err) {
			error = errorText(err);
		}
	}

	async function enter(divisionId: string) {
		try {
			await api.post(`/divisions/${divisionId}/teams`, { teamId: t.id });
			refreshAll();
		} catch (e) {
			error = errorText(e);
		}
	}

	async function setJersey(playerId: string, jersey: string) {
		try {
			await api.patch(`/teams/${t.id}/roster/${playerId}`, { jersey: jersey || null });
		} catch (e) {
			error = errorText(e);
		}
	}

	async function removePlayer(playerId: string, name: string) {
		if (!confirm(tr("Remove {0} from {1}?", [name, t.name]))) return;
		try {
			await api.del(`/teams/${t.id}/roster/${playerId}`);
			refreshAll();
		} catch (e) {
			error = errorText(e);
		}
	}
</script>

<svelte:head><title>{tr("{0} · Somos Sports", [t.name])}</title></svelte:head>

<div class="stack" style="gap:16px">
	<a href="/me" class="back">{tr("← Me")}</a>
	{#if error}<div class="error-box">{error}</div>{/if}
	<div class="card pad stack hero" style="--c:{t.color}">
		<h1>{t.name}</h1>
		<p class="muted">{sport(t.sport).emoji} {tr(sport(t.sport).label)} · {t.season}{t.ageGroup ? ` · ${t.ageGroup}` : ''}{t.clubName ? ` · ${t.clubName}` : ''}</p>
		<div class="row wrap">
			{#if t.canManage}<a class="btn btn-primary small" href="/events/new?team={t.id}">{tr("+ Add event")}</a>{/if}
			<a class="btn small" href="/chat?team={t.id}"><Icon name="chat" size={16} /> {tr("Team chat")}</a>
			<a class="btn small" href="/calendar?team={t.id}"><Icon name="sync" size={16} /> {tr("Subscribe to this team")}</a>
			{#if !t.canManage}<ReportDialog targetKind="team" targetId={t.id} name={t.name} />{/if}
		</div>
	</div>

	{#if data.requests.length}
		<section class="card pad stack">
			<h2>{tr("Asking to join")} <span class="faint small">({data.requests.length})</span></h2>
			<ul class="list">
				{#each data.requests as r (r.id)}
					<li class="stack" style="gap:6px">
						<div class="row between"><span><span class="bold">{r.playerName}</span> <span class="muted">· {r.age}</span></span><span class="small faint">{ago(r.createdAt)}</span></div>
						{#if r.requestedBy}<span class="small muted">{tr("Asked by {0}", [r.requestedBy])}</span>{/if}
						{#if r.message}<p class="note">{r.message}</p>{/if}
						<div class="row"><button class="primary small" onclick={() => decide(r.id, 'accept')}>{tr("Accept")}</button><button class="small" onclick={() => decide(r.id, 'decline')}>{tr("Decline")}</button></div>
					</li>
				{/each}
			</ul>
			<p class="small muted">{tr("From Find a team. Accepting adds the player to the roster and their family gets the schedule and team chat.")}</p>
		</section>
	{/if}

	{#if data.divisions.length}
		<section class="card pad stack">
			<h2><Icon name="trophy" size={20} /> {tr("Leagues")}</h2>
			{#each data.divisions as d (d.divisionId)}
				<div class="row wrap">
					<span class="grow"><span class="bold">{d.leagueName}</span> · {d.divisionName} <span class="small muted">{d.orgName}</span></span>
					{#if d.status === 'accepted'}<span class="badge ok">{tr("In")}</span>
					{:else if d.status === 'pending'}<span class="badge warn">{tr("Waiting for the league")}</span>
					{:else if d.status === 'declined'}<span class="badge">{tr("Declined")}</span>
					{:else}<button class="small" onclick={() => enter(d.divisionId)}>{tr("Enter team")}</button>{/if}
				</div>
			{/each}
		</section>
	{/if}

	<TeamExtras teamId={t.id} staff={t.canManage} />
	{#if t.canManage}<Payouts kind="team" id={t.id} />{/if}
	<TeamTrips teamId={t.id} staff={t.canManage} events={data.events} mine={t.myPlayerIds} />
	{#if t.familyInviteCode}<RosterTools teamId={t.id} />{/if}

	{#if t.familyInviteCode}
		<section class="card pad stack">
			<div class="row between wrap">
				<h2>{tr("Public listing")}</h2>
				{#if !editingListing}<button class="small" onclick={() => (editingListing = true)}><Icon name="edit" size={14} /> {tr("Edit")}</button>{/if}
			</div>
			{#if editingListing}
				<form class="stack" onsubmit={saveListing}>
					<label class="row small"><input type="checkbox" bind:checked={listing.listed} style="width:auto" /> {tr("List publicly")}</label>
					<label class="row small"><input type="checkbox" bind:checked={listing.recruiting} disabled={!listing.listed} style="width:auto" /> {tr("Taking new players")}</label>
					<label class="row small"><input type="checkbox" bind:checked={listing.publicClips} style="width:auto" /> {tr("Let families post game clips publicly")}</label>
					<p class="small muted">{tr("Clips show other families’ kids. When this is off, clips are shared with families only. You’re told when one goes public and can take it down.")}</p>
					<div class="grid-2">
						<label class="field">{tr("Level")} <select bind:value={listing.level}>{#each LEVELS as l (l.id)}<option value={l.id}>{tr(l.label)}</option>{/each}</select></label>
						<label class="field">{tr("Who plays")} <select bind:value={listing.gender}>{#each GENDERS as g (g.id)}<option value={g.id}>{tr(g.label)}</option>{/each}</select></label>
						<label class="field">{tr("Town or city")} <input bind:value={listing.city} /></label>
						<label class="field">{tr("Time zone")} <select bind:value={listing.timezone}>{#each ZONES.includes(listing.timezone) ? ZONES : [listing.timezone, ...ZONES] as z (z)}<option value={z}>{zoneLabel(z)}</option>{/each}</select></label>
					</div>
					<label class="field">{tr("About the team")} <textarea bind:value={listing.about} rows="3" placeholder={tr("Practice days, tryouts, cost…")}></textarea></label>
					<p class="small muted">{tr("Families see the team's name, sport, ages, level, town, coaches and this note. Never the roster.")}</p>
					<div class="row"><button class="primary small">{tr("Save")}</button><button type="button" class="small ghost" onclick={() => (editingListing = false)}>{tr("Cancel")}</button></div>
				</form>
			{:else}
				<p class="small">{#if t.listed}<span class="badge ok">{tr("Listed")}</span> {t.recruiting ? tr("Families can ask to join.") : tr("Shown as full: no new requests.")}{:else}<span class="badge">{tr("Not listed")}</span> {tr("Only people with your invite code can find this team.")}{/if}</p>
			{/if}
		</section>

		<section class="card pad stack">
			<h2>{tr("Invite families and coaches")}</h2>
			<div class="codes">
				<div class="code">
					<span class="section-title">{tr("Families")}</span>
					<span class="big">{t.familyInviteCode}</span>
					<div class="row"><button class="small" onclick={() => copy(t.familyInviteCode!)}>{copied === t.familyInviteCode ? tr("Copied!") : tr("Share link")}</button><button class="small ghost" onclick={() => rotate('family')}>{tr("New code")}</button></div>
				</div>
				{#if t.staffInviteCode}
					<div class="code">
						<span class="section-title">{t.staffInviteRole === 'manager' ? tr("Team managers") : tr("Assistant coaches")}</span>
						<span class="big">{t.staffInviteCode}</span>
						<div class="row wrap"><button class="small" onclick={() => copy(t.staffInviteCode!)}>{copied === t.staffInviteCode ? tr("Copied!") : tr("Share link")}</button><button class="small ghost" onclick={() => rotate('staff', t.staffInviteRole === 'manager' ? 'manager' : 'coach')}>{tr("New code")}</button><button class="small ghost" onclick={() => rotate('staff', t.staffInviteRole === 'manager' ? 'coach' : 'manager')}>{t.staffInviteRole === 'manager' ? tr("Make it a coach code") : tr("Make it a manager code")}</button></div>
						<span class="tiny faint">{tr("Works for 14 days.")}</span>
					</div>
				{/if}
			</div>
			<p class="small muted">{tr("Each guardian joins with their own login and picks which of their kids play on this team.")}</p>
			{#if t.families}
				<a class="row card pad families" href="/teams/{t.id}/families">
					<Icon name="link" size={18} />
					<span class="grow"><span class="bold">{tr("Imported families")}</span><br /><span class="small muted">{tr("{0} of {1} linked to an account", [t.families.linked, t.families.total])}</span></span>
					<span class="faint">›</span>
				</a>
			{/if}
		</section>
	{/if}

	<div class="cols">
		<section class="card pad stack">
			<h2>{tr("Roster")} <span class="faint small">({t.roster.length})</span></h2>
			<ul class="list">
				{#each t.roster as r (r.playerId)}
					<li class="row">
						{#if t.canManage}
							<input class="jersey" value={r.jersey ?? ''} placeholder="#" aria-label={tr("Jersey for {0}", [r.firstName])} onchange={(e) => setJersey(r.playerId, e.currentTarget.value)} />
						{:else}
							<span class="jersey ro">{r.jersey ?? ''}</span>
						{/if}
						<div class="grow">
							<div class="bold">{r.firstName} {r.lastName}{#if r.position}<span class="small muted"> · {r.position}</span>{/if}</div>
							<div class="small muted">{#if r.guardians.length}{r.guardians.map((g) => g.name).join(', ')}{:else if t.families}<a href="/teams/{t.id}/families">{tr("Family not linked yet")}</a>{/if}</div>
						</div>
						{#if t.canManage || t.myPlayerIds.includes(r.playerId)}
							<button class="small ghost danger" onclick={() => removePlayer(r.playerId, r.firstName)} aria-label={tr("Remove {0}", [r.firstName])}>{tr("Remove")}</button>
						{/if}
					</li>
				{:else}
					<li class="muted small">{tr("No players yet. Share the family code.")}</li>
				{/each}
			</ul>
			<h3 class="section-title">{tr("Staff")}</h3>
			<ul class="list">
				{#each t.staff as s (s.userId)}<li class="row"><span class="grow">{s.name}</span><span class="badge brand">{trv(s.role)}</span>{#if t.familyInviteCode && t.staff.length > 1}<button class="small ghost danger" onclick={() => removeStaff(s)}>{s.userId === data.user?.id ? tr('Leave') : tr('Remove')}</button>{/if}</li>{/each}
			</ul>
		</section>

		<section class="card pad stack">
			<h2>{tr("Upcoming")}</h2>
			<ul class="list">
				{#each data.events.filter((e) => new Date(e.endsAt) > new Date()).slice(0, 12) as e (e.id)}
					<li><a href="/events/{e.id}" class="row ev" class:cx={e.status === 'cancelled'}>
						<span class="tl">{eventTypeLabel(e.type, e.sport)}</span>
						<span class="grow"><span class="bold">{e.displayTitle}</span><br /><span class="small muted">{shortDate(e.startsAt)} · {time(e.startsAt)} · {e.locationName ?? 'TBD'}</span></span>
					</a></li>
				{:else}
					<li class="muted small">{tr("Nothing scheduled.")}</li>
				{/each}
			</ul>
		</section>

		<PastGames teamId={t.id} />
	</div>
</div>

<style>
	.codes { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
	.code { background: var(--surface-2); border: 1.5px dashed var(--border); border-radius: var(--radius-sm); padding: 12px; display: flex; flex-direction: column; gap: 6px; }
	.big { font-family: var(--display); font-size: 2.2rem; font-weight: 700; letter-spacing: 0.12em; line-height: 1; padding-top: 4px; }
	.tl { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .85rem; color: var(--muted); width: 84px; flex: none; padding-top: 2px; }
	.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
	@media (max-width: 760px) { .cols { grid-template-columns: 1fr; } }
	.list { list-style: none; margin: 0; padding: 0; }
	.list li { padding: 8px 0; border-bottom: 1px solid var(--border); }
	.list li:last-child { border-bottom: none; }
	.jersey { width: 46px; text-align: center; padding: 5px; font-family: var(--display); font-size: 1.3rem; font-weight: 700; }
	.jersey.ro { display: inline-block; color: var(--muted); }
	.ev { color: var(--text); align-items: flex-start; }
	.ev:hover { text-decoration: none; }
	.cx .bold { text-decoration: line-through; color: var(--muted); }
	.note { margin: 0; padding: 8px 10px; background: var(--surface-2); border-radius: var(--radius-sm); }
</style>
