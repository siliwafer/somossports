<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';

	let { data } = $props();
	const u = $derived(data.user!);
	let name = $state('');
	let saved = $state(false);
	let error = $state('');
	let clubName = $state('');
	let pw = $state({ current: '', next: '', confirm: '' });
	let pwMessage = $state('');
	let verifySent = $state(false);
	let deleting = $state(false);
	let deletePassword = $state('');
	let home = $state('');
	let homeMsg = $state('');
	$effect(() => {
		name = u.name;
		home = data.roles?.homeAddress ?? '';
	});
	async function saveHome(e: SubmitEvent) {
		e.preventDefault();
		homeMsg = '';
		try {
			await api.put('/me/home', { address: home });
			homeMsg = home ? 'Saved.' : 'Removed.';
		} catch (err) {
			homeMsg = errorText(err);
		}
	}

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

	async function changePassword(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		pwMessage = '';
		if (pw.next !== pw.confirm) {
			error = "The new passwords don't match";
			return;
		}
		try {
			await api.post('/me/password', { current: pw.current, password: pw.next });
			pw = { current: '', next: '', confirm: '' };
			pwMessage = 'Password changed. Your other devices were signed out.';
		} catch (err) {
			error = errorText(err);
		}
	}

	async function resendVerification() {
		try {
			await api.post('/auth/verification');
			verifySent = true;
		} catch (err) {
			error = errorText(err);
		}
	}

	async function deleteAccount(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			await api.post('/me/delete', { password: deletePassword });
			goto('/login', { refreshAll: true });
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
	<div class="page-head"><h1>Settings</h1>{#if saved}<span class="badge ok">Saved</span>{/if}</div>

	{#if error}<div class="error-box">{error}</div>{/if}
	<section class="card pad stack">
		<h2>Profile</h2>
		<label class="field">Name <input bind:value={name} onchange={() => save({ name })} /></label>
		<p class="small muted">{u.email} · {u.tier === 'adult' ? (u.isGuardian ? 'Guardian' : 'Adult') : u.tier === 'teen' ? 'Player (13–17)' : 'Player (under 13, restricted)'}</p>
		{#if u.emailVerified}
			<p class="small"><span class="badge ok">Email confirmed</span></p>
		{:else}
			<p class="small row wrap"><span class="badge warn">Email not confirmed</span>
				{#if verifySent}Sent. Check your inbox.{:else}<button class="small" onclick={resendVerification}>Resend confirmation email</button>{/if}</p>
		{/if}
	</section>
	<section class="card pad stack">
		<h2>Password</h2>
		<form class="stack" onsubmit={changePassword}>
			<label class="field">Current password <input type="password" bind:value={pw.current} autocomplete="current-password" required /></label>
			<label class="field">New password <input type="password" bind:value={pw.next} minlength="8" maxlength="200" autocomplete="new-password" required /></label>
			<label class="field">Confirm new password <input type="password" bind:value={pw.confirm} minlength="8" maxlength="200" autocomplete="new-password" required /></label>
			<div class="row"><button>Change password</button>{#if pwMessage}<span class="small muted">{pwMessage}</span>{/if}</div>
		</form>
	</section>
	<section class="card pad stack">
		<h2>Notifications</h2>
		<label class="row"><input type="checkbox" checked={u.preferences.notifyChanges} onchange={(e) => save({ notifyChanges: e.currentTarget.checked })} /> Schedule changes and new events</label>
		<label class="row"><input type="checkbox" checked={u.preferences.notifyChat} onchange={(e) => save({ notifyChat: e.currentTarget.checked })} /> Chat messages</label>
		<label class="row"><input type="checkbox" checked={u.preferences.notifyReminders} onchange={(e) => save({ notifyReminders: e.currentTarget.checked })} /> RSVP reminders</label>
		<p class="small faint">Cancellations and weather alerts are always sent.</p>
	</section>
	<section class="card pad stack">
		<h2>Drive times</h2>
		<p class="small muted">“When to leave” uses your phone’s or browser’s location when you allow it. If you don’t, it starts from this address. It’s looked up once on a map service to find it, and isn’t shown to anyone.</p>
		<form class="row wrap" onsubmit={saveHome}>
			<input class="grow" bind:value={home} placeholder="Home address (optional)" autocomplete="street-address" style="max-width:420px" />
			<button>Save</button>
			{#if homeMsg}<span class="small muted">{homeMsg}</span>{/if}
		</form>
	</section>
	{#if u.tier === 'adult'}
		<section class="card pad stack">
			<h2>Run a club?</h2>
			<p class="small muted">Create a club to see every team, coach and game in one place and assign directors, registrars, treasurers and schedulers.</p>
			<form class="row" onsubmit={createClub}><input bind:value={clubName} placeholder="Club name" required /><button>Create club</button></form>
		</section>
	{/if}
	<section class="card pad stack">
		<h2>Your data</h2>
		<p class="small muted">Download everything TeamLedger holds about you{u.isGuardian ? ' and your children' : ''}, as a JSON file.</p>
		<a class="btn" style="align-self:flex-start" href="/api/v1/me/export" download>Download my data</a>
		{#if !deleting}
			<button class="danger" style="align-self:flex-start" onclick={() => (deleting = true)}>Delete my account…</button>
		{:else}
			<form class="stack danger-zone" onsubmit={deleteAccount}>
				<p class="small"><strong>This can't be undone.</strong> Your account is deleted straight away.
					{#if u.isGuardian}If you're the last guardian in your household, your children's profiles and logins are deleted too.{/if}
					Messages you posted in team chats stay, without your name.</p>
				<label class="field">Enter your password to confirm <input type="password" bind:value={deletePassword} autocomplete="current-password" required /></label>
				<div class="row"><button class="danger">Delete my account</button><button type="button" class="ghost" onclick={() => (deleting = false)}>Cancel</button></div>
			</form>
		{/if}
		<p class="small faint"><a href="/privacy">Privacy policy</a> · <a href="/terms">Terms</a></p>
	</section>
	<button class="danger" style="align-self:flex-start" onclick={logout}>Sign out</button>
</div>

<style>
	.danger-zone { border: 1px solid var(--danger); border-radius: 10px; padding: 14px; }
</style>
