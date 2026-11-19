<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { page } from '$app/state';
	import { refreshAll } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { cap, shortDate, time, typeLabel } from '#lib/format.ts';
	import type { Team } from '#lib/types.ts';

	let { data } = $props();
	const t = $derived(data.team);
	let error = $state('');
	let copied = $state('');

	async function rotate(kind: 'family' | 'staff') {
		if (!confirm('Make a new code? The old one will stop working.')) return;
		try {
			await api.post<Team>(`/teams/${t.id}/invites`, { kind });
			refreshAll();
		} catch (e) {
			error = errorText(e);
		}
	}

	async function copy(code: string) {
		const link = `${page.url.origin}/join/${code}`;
		await navigator.clipboard.writeText(link);
		copied = code;
		setTimeout(() => (copied = ''), 1500);
	}

	async function setJersey(playerId: string, jersey: string) {
		try {
			await api.patch(`/teams/${t.id}/roster/${playerId}`, { jersey: jersey || null });
		} catch (e) {
			error = errorText(e);
		}
	}

	async function removePlayer(playerId: string, name: string) {
		if (!confirm(`Remove ${name} from ${t.name}?`)) return;
		try {
			await api.del(`/teams/${t.id}/roster/${playerId}`);
			refreshAll();
		} catch (e) {
			error = errorText(e);
		}
	}
</script>

<svelte:head><title>{t.name} · TeamLedger</title></svelte:head>

<div class="stack" style="gap:16px">
	<a href="/teams" class="back">← Teams</a>
	{#if error}<div class="error-box">{error}</div>{/if}
	<div class="card pad stack hero" style="--c:{t.color}">
		<h1>{t.name}</h1>
		<p class="muted">{cap(t.sport)} · {t.season}{t.ageGroup ? ` · ${t.ageGroup}` : ''}{t.clubName ? ` · ${t.clubName}` : ''}</p>
		<div class="row wrap">
			{#if t.canManage}<a class="btn btn-primary small" href="/events/new?team={t.id}">+ Add event</a>{/if}
			<a class="btn small" href="/chat?team={t.id}"><Icon name="chat" size={16} /> Team chat</a>
			<a class="btn small" href="/calendar?team={t.id}"><Icon name="sync" size={16} /> Subscribe to this team</a>
		</div>
	</div>

	{#if t.familyInviteCode}
		<section class="card pad stack">
			<h2>Invite families and coaches</h2>
			<div class="codes">
				<div class="code">
					<span class="section-title">Families</span>
					<span class="big">{t.familyInviteCode}</span>
					<div class="row"><button class="small" onclick={() => copy(t.familyInviteCode!)}>{copied === t.familyInviteCode ? 'Copied!' : 'Copy link'}</button><button class="small ghost" onclick={() => rotate('family')}>New code</button></div>
				</div>
				{#if t.staffInviteCode}
					<div class="code">
						<span class="section-title">Assistant coaches</span>
						<span class="big">{t.staffInviteCode}</span>
						<div class="row"><button class="small" onclick={() => copy(t.staffInviteCode!)}>{copied === t.staffInviteCode ? 'Copied!' : 'Copy link'}</button><button class="small ghost" onclick={() => rotate('staff')}>New code</button></div>
					</div>
				{/if}
			</div>
			<p class="small muted">Each guardian joins with their own login and picks which of their kids play on this team.</p>
		</section>
	{/if}

	<div class="cols">
		<section class="card pad stack">
			<h2>Roster <span class="faint small">({t.roster.length})</span></h2>
			<ul class="list">
				{#each t.roster as r (r.playerId)}
					<li class="row">
						{#if t.canManage}
							<input class="jersey" value={r.jersey ?? ''} placeholder="#" aria-label="Jersey for {r.firstName}" onchange={(e) => setJersey(r.playerId, e.currentTarget.value)} />
						{:else}
							<span class="jersey ro">{r.jersey ?? ''}</span>
						{/if}
						<div class="grow">
							<div class="bold">{r.firstName} {r.lastName}{#if r.position}<span class="small muted"> · {r.position}</span>{/if}</div>
							<div class="small muted">{r.guardians.map((g) => g.name).join(', ')}</div>
						</div>
						{#if t.canManage || t.myPlayerIds.includes(r.playerId)}
							<button class="small ghost danger" onclick={() => removePlayer(r.playerId, r.firstName)} aria-label="Remove {r.firstName}">Remove</button>
						{/if}
					</li>
				{:else}
					<li class="muted small">No players yet. Share the family code.</li>
				{/each}
			</ul>
			<h3 class="section-title">Staff</h3>
			<ul class="list">
				{#each t.staff as s (s.userId)}<li class="row"><span class="grow">{s.name}</span><span class="badge brand">{cap(s.role)}</span></li>{/each}
			</ul>
		</section>

		<section class="card pad stack">
			<h2>Upcoming</h2>
			<ul class="list">
				{#each data.events.slice(0, 12) as e (e.id)}
					<li><a href="/events/{e.id}" class="row ev" class:cx={e.status === 'cancelled'}>
						<span class="tl">{typeLabel[e.type]}</span>
						<span class="grow"><span class="bold">{e.displayTitle}</span><br /><span class="small muted">{shortDate(e.startsAt)} · {time(e.startsAt)} · {e.locationName ?? 'TBD'}</span></span>
					</a></li>
				{:else}
					<li class="muted small">Nothing scheduled.</li>
				{/each}
			</ul>
		</section>
	</div>
</div>

<style>
	.codes { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
	.code { background: var(--surface-2); border: 1.5px dashed var(--border); border-radius: var(--radius-sm); padding: 12px; display: flex; flex-direction: column; gap: 6px; }
	.big { font-family: var(--display); font-size: 2.2rem; font-weight: 700; letter-spacing: 0.12em; line-height: 1; padding-top: 4px; }
	.tl { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; font-size: .85rem; color: var(--muted); width: 84px; flex: none; padding-top: 3px; }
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
</style>
