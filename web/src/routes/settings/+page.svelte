<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';

	let { data } = $props();
	const u = $derived(data.user!);
	let name = $state('');
	let saved = $state(false);
	let error = $state('');
	let clubName = $state('');
	$effect(() => {
		name = u.name;
	});

	async function save(patch: Record<string, unknown>) {
		error = '';
		try {
			await api.patch('/me', patch);
			saved = true;
			setTimeout(() => (saved = false), 1200);
			refreshAll();
		} catch (e) {
			error = errorText(e);
		}
	}

	async function createClub(e: SubmitEvent) {
		e.preventDefault();
		try {
			const c = await api.post<{ id: string }>('/clubs', { name: clubName });
			goto(`/club/${c.id}`, { refreshAll: true });
		} catch (err) {
			error = errorText(err);
		}
	}

	async function logout() {
		await api.post('/auth/logout');
		goto('/login', { refreshAll: true });
	}
</script>

<svelte:head><title>Settings · TeamLedger</title></svelte:head>

<div class="stack" style="gap:18px; max-width:640px">
	<div class="row between"><h1>Settings</h1>{#if saved}<span class="badge ok">Saved</span>{/if}</div>
	{#if error}<div class="error-box">{error}</div>{/if}
	<section class="card pad stack">
		<h2>Profile</h2>
		<label class="field">Name <input bind:value={name} onchange={() => save({ name })} /></label>
		<p class="small muted">{u.email} · {u.tier === 'adult' ? (u.isGuardian ? 'Guardian' : 'Adult') : u.tier === 'teen' ? 'Player (13–17)' : 'Player (under 13, restricted)'}</p>
	</section>
	<section class="card pad stack">
		<h2>Notifications</h2>
		<label class="row"><input type="checkbox" checked={u.preferences.notifyChanges} onchange={(e) => save({ notifyChanges: e.currentTarget.checked })} /> Schedule changes and new events</label>
		<label class="row"><input type="checkbox" checked={u.preferences.notifyChat} onchange={(e) => save({ notifyChat: e.currentTarget.checked })} /> Chat messages</label>
		<label class="row"><input type="checkbox" checked={u.preferences.notifyReminders} onchange={(e) => save({ notifyReminders: e.currentTarget.checked })} /> RSVP reminders</label>
		<p class="small faint">Cancellations and weather alerts are always sent.</p>
	</section>
	{#if u.tier === 'adult'}
		<section class="card pad stack">
			<h2>Run a club?</h2>
			<p class="small muted">Create a club to see every team, coach and game in one place and assign directors, registrars, treasurers and schedulers.</p>
			<form class="row" onsubmit={createClub}><input bind:value={clubName} placeholder="Club name" required /><button>Create club</button></form>
		</section>
	{/if}
	<button class="danger" style="align-self:flex-start" onclick={logout}>Sign out</button>
</div>
