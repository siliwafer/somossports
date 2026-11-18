<script lang="ts">
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { cap } from '#lib/format.ts';
	import type { Team } from '#lib/types.ts';

	let { data } = $props();
	let code = $state('');
	let showCreate = $state(false);
	let form = $state({ name: '', sport: 'soccer', season: '', ageGroup: '', role: 'coach', clubId: '' });
	let error = $state('');

	const accessLabel = { staff: 'You coach', club: 'Club', family: 'Family', player: 'Player' } as const;

	function join(e: SubmitEvent) {
		e.preventDefault();
		if (code.trim()) goto(`/join/${code.trim().toUpperCase()}`);
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			const t = await api.post<Team>('/teams', { ...form, ageGroup: form.ageGroup || null, clubId: form.clubId || null });
			goto(`/teams/${t.id}`, { refreshAll: true });
		} catch (err) {
			error = errorText(err);
		}
	}
</script>

<svelte:head><title>Teams · TeamLedger</title></svelte:head>

<div class="stack" style="gap:18px">
	<div class="row between wrap">
		<h1>Teams</h1>
		{#if data.user?.tier === 'adult'}<button class="primary small" onclick={() => (showCreate = !showCreate)}>+ Create a team</button>{/if}
	</div>

	{#if showCreate}
		<form class="card pad stack" onsubmit={create}>
			<h2>New team</h2>
			{#if error}<div class="error-box">{error}</div>{/if}
			<div class="grid-2">
				<label class="field">Team name <input bind:value={form.name} required placeholder="Bayside Thunder U12G" /></label>
				<label class="field">Sport
					<select bind:value={form.sport}>
						{#each ['soccer', 'basketball', 'baseball', 'softball', 'volleyball', 'hockey', 'lacrosse', 'football', 'swimming', 'other'] as s}<option value={s}>{cap(s)}</option>{/each}
					</select>
				</label>
				<label class="field">Season <input bind:value={form.season} required placeholder="Fall 2026" /></label>
				<label class="field">Age group <input bind:value={form.ageGroup} placeholder="U12" /></label>
				<label class="field">Your role <select bind:value={form.role}><option value="coach">Coach</option><option value="manager">Team manager</option></select></label>
				{#if data.clubs.length}
					<label class="field">Club <select bind:value={form.clubId}><option value="">Independent team</option>{#each data.clubs as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
				{/if}
			</div>
			<div class="row"><button class="primary">Create team</button><button type="button" class="ghost" onclick={() => (showCreate = false)}>Cancel</button></div>
			<p class="small muted">You'll get an invite code to share with families. Team chat, a parents-only thread and an announcements channel are set up for you.</p>
		</form>
	{/if}

	<form class="card pad row wrap" onsubmit={join}>
		<span class="bold">Have an invite code?</span>
		<input class="grow" style="max-width:200px; text-transform:uppercase" bind:value={code} placeholder="ABC-123" aria-label="Invite code" />
		<button>Join</button>
	</form>

	<div class="teams">
		{#each data.teams as t (t.id)}
			<a class="card pad team" href="/teams/{t.id}" style="--c:{t.color}">
				<div class="row between">
					<span class="badge brand">{accessLabel[t.access]}</span>
					<span class="small faint">{t.rosterCount} player{t.rosterCount === 1 ? "" : "s"}</span>
				</div>
				<h2>{t.name}</h2>
				<p class="small muted">{cap(t.sport)} · {t.season}{t.clubName ? ` · ${t.clubName}` : ''}</p>
			</a>
		{:else}
			<div class="card empty">You're not on any teams yet. Ask your coach for an invite code, or create a team.</div>
		{/each}
	</div>
</div>

<style>
	.teams { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
	.team { display: flex; flex-direction: column; gap: 8px; color: var(--text); border-top: 4px solid var(--c); }
	.team:hover { text-decoration: none; border-color: var(--c); }
</style>
