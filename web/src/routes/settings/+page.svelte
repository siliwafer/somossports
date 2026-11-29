<script lang="ts">
	import { tr, LOCALES } from '#lib/i18n/index.svelte.ts';
	import { goto, refreshAll } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { APP_ICONS } from '#lib/appicons.ts';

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
	async function setLanguage(v: string) {
		await api.put('/me/locale', { locale: v || null });
		location.reload();
	}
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
			homeMsg = home ? tr('Saved.') : tr('Removed.');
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
			error = tr("The new passwords don't match");
			return;
		}
		try {
			await api.post('/me/password', { current: pw.current, password: pw.next });
			pw = { current: '', next: '', confirm: '' };
			pwMessage = tr("Password changed. Your other devices were signed out.");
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

<svelte:head><title>{tr("Settings · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:18px; max-width:640px">
	<div class="page-head"><h1>{tr("Settings")}</h1>{#if saved}<span class="badge ok">{tr("Saved")}</span>{/if}</div>

	{#if error}<div class="error-box">{error}</div>{/if}
	<section class="card pad stack">
		<h2>{tr("Profile")}</h2>
		<label class="field">{tr("Name")} <input bind:value={name} onchange={() => save({ name })} /></label>
		<p class="small muted">{u.email} · {u.tier === 'adult' ? (u.isGuardian ? tr("Guardian") : tr("Adult")) : u.tier === 'teen' ? tr("Player (13–17)") : tr("Player (under 13, restricted)")}</p>
		{#if u.emailVerified}
			<p class="small"><span class="badge ok">{tr("Email confirmed")}</span></p>
		{:else}
			<p class="small row wrap"><span class="badge warn">{tr("Email not confirmed")}</span>
				{#if verifySent}{tr("Sent. Check your inbox.")}{:else}<button class="small" onclick={resendVerification}>{tr("Resend confirmation email")}</button>{/if}</p>
		{/if}
	</section>
	<section class="card pad stack">
		<h2>{tr("Language")}</h2>
		<select style="max-width:260px" value={data.localeChoice ?? ''} onchange={(e) => setLanguage(e.currentTarget.value)}>
			<option value="">{tr("Same as this device")}</option>
			{#each LOCALES as l (l.id)}<option value={l.id}>{l.label}</option>{/each}
		</select>
	</section>

	<section class="card pad stack">
		<h2>{tr("App icon")}</h2>
		<p class="small muted">{tr("Pick the icon for the Somos Sports app on your phone. This browser tab uses it too while you’re signed in.")}</p>
		<div class="icons" role="radiogroup" aria-label={tr("App icon")}>
			{#each APP_ICONS as i (i.id)}
				<button type="button" class="pick" class:on={u.appIcon === i.id} role="radio" aria-checked={u.appIcon === i.id} onclick={() => save({ appIcon: i.id })}>
					<img src="/icons/{i.id}.svg" alt="" width="56" height="56" />
					<span class="small">{tr(i.label)}</span>
				</button>
			{/each}
		</div>
	</section>

	<section class="card pad stack">
		<h2>{tr("Password")}</h2>
		<form class="stack" onsubmit={changePassword}>
			<label class="field">{tr("Current password")} <input type="password" bind:value={pw.current} autocomplete="current-password" required /></label>
			<label class="field">{tr("New password")} <input type="password" bind:value={pw.next} minlength="8" maxlength="200" autocomplete="new-password" required /></label>
			<label class="field">{tr("Confirm new password")} <input type="password" bind:value={pw.confirm} minlength="8" maxlength="200" autocomplete="new-password" required /></label>
			<div class="row"><button>{tr("Change password")}</button>{#if pwMessage}<span class="small muted">{pwMessage}</span>{/if}</div>
		</form>
	</section>
	<section class="card pad stack">
		<h2>{tr("Notifications")}</h2>
		<label class="row"><input type="checkbox" checked={u.preferences.notifyChanges} onchange={(e) => save({ notifyChanges: e.currentTarget.checked })} /> {tr("Schedule changes and new events")}</label>
		<label class="row"><input type="checkbox" checked={u.preferences.notifyChat} onchange={(e) => save({ notifyChat: e.currentTarget.checked })} /> {tr("Chat messages")}</label>
		<label class="row"><input type="checkbox" checked={u.preferences.notifyReminders} onchange={(e) => save({ notifyReminders: e.currentTarget.checked })} /> {tr("Reminders for what needs you")}</label>
		<p class="small faint">{tr("Cancellations and weather alerts are always sent.")}</p>
	</section>
	<section class="card pad stack">
		<h2>{tr("Drive times")}</h2>
		<p class="small muted">{tr("“When to leave” uses your phone’s or browser’s location when you allow it. If you don’t, it starts from this address. It’s looked up once on a map service to find it, and isn’t shown to anyone.")}</p>
		<form class="row wrap" onsubmit={saveHome}>
			<input class="grow" bind:value={home} placeholder={tr("Home address (optional)")} autocomplete="street-address" style="max-width:420px" />
			<button>{tr("Save")}</button>
			{#if homeMsg}<span class="small muted">{homeMsg}</span>{/if}
		</form>
	</section>
	{#if u.tier === 'adult'}
		<section class="card pad stack">
			<h2>{tr("Run a club?")}</h2>
			<p class="small muted">{tr("Create a club to see every team, coach and game in one place and assign directors, registrars, treasurers and schedulers.")}</p>
			<form class="row" onsubmit={createClub}><input bind:value={clubName} placeholder={tr("Club name")} required /><button>{tr("Create club")}</button></form>
		</section>
	{/if}
	<section class="card pad stack">
		<h2>{tr("Your data")}</h2>
		<p class="small muted">{u.isGuardian ? tr("Download everything Somos Sports holds about you and your children, as a JSON file.") : tr("Download everything Somos Sports holds about you, as a JSON file.")}</p>
		<a class="btn" style="align-self:flex-start" href="/api/v1/me/export" download>{tr("Download my data")}</a>
		{#if !deleting}
			<button class="danger" style="align-self:flex-start" onclick={() => (deleting = true)}>{tr("Delete my account…")}</button>
		{:else}
			<form class="stack danger-zone" onsubmit={deleteAccount}>
				<p class="small"><strong>{tr("This can't be undone.")}</strong> {tr("Your account is deleted straight away.")}
					{#if u.isGuardian}{tr("If you're the last guardian in your household, your children's profiles and logins are deleted too.")}{/if}
					{tr("Messages you posted in team chats stay, without your name.")}</p>
				<label class="field">{tr("Enter your password to confirm")} <input type="password" bind:value={deletePassword} autocomplete="current-password" required /></label>
				<div class="row"><button class="danger">{tr("Delete my account")}</button><button type="button" class="ghost" onclick={() => (deleting = false)}>{tr("Cancel")}</button></div>
			</form>
		{/if}
		<p class="small faint"><a href="/privacy">{tr("Privacy policy")}</a> · <a href="/terms">{tr("Terms")}</a></p>
	</section>
	<button class="danger" style="align-self:flex-start" onclick={logout}>{tr("Sign out")}</button>
</div>

<style>
	.icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 10px; }
	.pick { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px; border: 2px solid transparent; border-radius: 14px; background: none; }
	.pick img { border-radius: 13px; display: block; }
	.pick.on { border-color: var(--accent); }
	.danger-zone { border: 1px solid var(--danger); border-radius: 10px; padding: 14px; }
</style>
