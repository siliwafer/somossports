<script lang="ts">
	import { tr, i18n } from '#lib/i18n/index.svelte.ts';
	import '../app.css';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api } from '#lib/client/api.ts';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import Logo from '#lib/components/Logo.svelte';
	import { mode, loadMode, setMode } from '#lib/client/mode.svelte.ts';

	let { data, children } = $props();
	// Set before anything renders (server and browser), and again if it changes.
	// svelte-ignore state_referenced_locally
	i18n.locale = data.locale;
	$effect.pre(() => {
		i18n.locale = data.locale;
	});

	let unreadNotes = $state(0);
	let verifySent = $state(false);

	async function resendVerification() {
		try {
			await api.post('/auth/verification');
			verifySent = true;
		} catch (err) {
			alert(err instanceof Error ? err.message : tr("Could not send the email"));
		}
	}
	let unreadChat = $state(0);

	const nav = $derived([
		{ href: '/today', label: tr("Today"), icon: 'today' as IconName, badge: 0, also: ['/events/'] as string[] },
		{ href: '/', label: tr("Schedule"), icon: 'schedule' as IconName, badge: 0, also: [] as string[] },
		{ href: '/chat', label: tr("Chat"), icon: 'chat' as IconName, badge: unreadChat, hidden: !data.user?.canMessage, also: [] },
		// Teams (and finding one), family, calendar sync and settings all live under Me.
		{ href: '/me', label: tr("Me"), icon: 'me' as IconName, badge: unreadNotes, also: ['/teams', '/discover', '/family', '/calendar', '/settings', '/notifications', '/orgs', '/refs', '/u/', '/payments', '/forms'] }
	].filter((n) => !n.hidden));

	// Email-link pages are full-screen, signed in or not.
	const standalone = $derived(['/verify/', '/reset/', '/consent/', '/forgot', '/welcome', '/l/', '/r/'].some((p) => page.url.pathname.startsWith(p)));
	const orgs = $derived(data.roles?.orgs ?? []);
	$effect(() => loadMode(orgs.map((o) => o.id)));
	const modeName = $derived(orgs.find((o) => o.id === mode.orgId)?.name ?? null);

	const active = (href: string, also: string[] = []) =>
		href === '/' ? page.url.pathname === '/' : [href, ...also].some((h) => page.url.pathname.startsWith(h));

	async function refreshCounts() {
		if (!data.user) return;
		try {
			const n = await api.get<{ unread: number }>('/notifications');
			unreadNotes = n.unread;
			if (data.user.canMessage) {
				const ch = await api.get<{ unread: number }[]>('/channels');
				unreadChat = ch.reduce((s, c) => s + c.unread, 0);
			}
		} catch {
			/* offline or signed out */
		}
	}

	$effect(() => {
		page.url.pathname; // refresh on navigation
		refreshCounts();
		const t = setInterval(refreshCounts, 30000);
		return () => clearInterval(t);
	});

	async function logout() {
		await api.post('/auth/logout');
		await goto('/login', { refreshAll: true });
	}
</script>

<svelte:head><title>{tr("TeamLedger")}</title></svelte:head>

{#if data.user && !standalone}
	<div class="shell">
		<aside class="sidebar">
			<a class="brand" href="/"><Logo size={30} /></a>
			{#if orgs.length}
				<label class="mode">
					<span>{tr("Viewing as")}</span>
					<select value={mode.orgId} onchange={(e) => setMode(e.currentTarget.value)} aria-label={tr("Switch between your own view and organizer mode")}>
						<option value="">{tr("{0} (you)", [data.user.name.split(' ')[0]])}</option>
						{#each orgs as o (o.id)}<option value={o.id}>{o.name}</option>{/each}
					</select>
				</label>
			{/if}
			<nav>
				{#each nav as item (item.href)}
					<a href={item.href} class:on={active(item.href, item.also)}>
						<Icon name={item.icon} size={20} />
						<span class="grow">{tr(item.label)}</span>
						{#if item.badge}<span class="count">{item.badge}</span>{/if}
					</a>
				{/each}
				{#if data.clubs.length}<div class="nav-label">{tr("Clubs")}</div>{/if}
				{#each data.clubs as club (club.id)}
					<a href="/club/{club.id}" class:on={active(`/club/${club.id}`)}>
						<Icon name="club" size={20} /><span class="grow ellipsis">{club.name}</span>
					</a>
				{/each}
			</nav>
			<div class="me">
				<a href="/notifications" class:on={active('/notifications')}>
					<Icon name="bell" size={20} /><span class="grow">{tr("Notifications")}</span>
					{#if unreadNotes}<span class="count">{unreadNotes}</span>{/if}
				</a>
				<a href="/me" class:on={active('/me')}>
					<span class="avatar" aria-hidden="true">{data.user.name.split(' ').map((w: string) => w[0]).slice(0, 2).join('')}</span>
					<span class="grow ellipsis">{data.user.name}</span>
				</a>
				<button class="signout" onclick={logout}><Icon name="out" size={16} /> {tr("Sign out")}</button>
			</div>
		</aside>

		<header class="topbar">
			<a class="brand" href="/"><Logo size={26} /></a>
			<div class="row" style="gap:4px">
				<a href="/notifications" class="iconlink" aria-label={tr("Notifications")}><Icon name="bell" size={22} />{#if unreadNotes}<span class="count">{unreadNotes}</span>{/if}</a>
				<a href="/settings" class="iconlink" aria-label={tr("Settings")}><Icon name="settings" size={22} /></a>
			</div>
		</header>

		<main>
			{#if orgs.length}
				<label class="mode-mobile">
					<Icon name="trophy" size={16} />
					<select value={mode.orgId} onchange={(e) => setMode(e.currentTarget.value)} aria-label={tr("Viewing as")}>
						<option value="">{tr("Viewing as {0}", [data.user.name.split(' ')[0]])}</option>
						{#each orgs as o (o.id)}<option value={o.id}>{tr("Organizer: {0}", [o.name])}</option>{/each}
					</select>
				</label>
			{/if}
			{#if modeName}
				<div class="mode-banner"><Icon name="trophy" size={16} /> <span class="grow">{tr("Organizer mode:")} <strong>{modeName}</strong></span><button class="small ghost" onclick={() => setMode('')}>{tr("Back to my view")}</button></div>
			{/if}
			{#if !data.user.emailVerified && !page.url.pathname.startsWith('/verify')}
				<div class="verify-banner">
					<span>{tr("Please confirm your email: we sent a link to")} <strong>{data.user.email}</strong>.</span>
					{#if verifySent}<span class="small">{tr("Sent. Check your inbox.")}</span>{:else}<button class="small" onclick={resendVerification}>{tr("Resend")}</button>{/if}
				</div>
			{/if}
			{@render children()}
		</main>

		<nav class="tabbar">
			{#each nav as item (item.href)}
				<a href={item.href} class:on={active(item.href, item.also)}>
					<Icon name={item.icon} size={22} />
					<span>{item.label === 'Calendar sync' ? tr("Sync") : item.label}</span>
					{#if item.badge}<span class="count">{item.badge}</span>{/if}
				</a>
			{/each}
		</nav>
	</div>
{:else}
	{@render children()}
{/if}

<style>
	.verify-banner {
		display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap;
		background: var(--accent-soft); border-left: 4px solid var(--accent); border-radius: var(--radius-sm);
		padding: 10px 14px; margin-bottom: 22px; font-size: .9rem;
	}
	.shell { display: grid; grid-template-columns: 248px 1fr; min-height: 100vh; }
	.mode { display: flex; flex-direction: column; gap: 4px; padding: 0 10px; font-size: .75rem; color: var(--panel-muted); text-transform: uppercase; letter-spacing: .1em; font-family: var(--display); font-weight: 700; }
	.mode select { background: rgb(255 255 255 / .07); color: var(--ink-panel-text); border-color: rgb(255 255 255 / .15); font-family: var(--body); text-transform: none; letter-spacing: 0; font-weight: 500; }
	.mode-mobile { display: none; }
	.mode-banner { display: flex; align-items: center; gap: 8px; background: var(--surface-2); border-left: 4px solid var(--accent); border-radius: var(--radius-sm); padding: 8px 12px; margin-bottom: 18px; font-size: .9rem; }

	/* The scoreboard: always dark, in both themes. */
	.sidebar {
		position: sticky; top: 0; height: 100vh;
		display: flex; flex-direction: column; gap: 22px;
		padding: 20px 12px 16px;
		background: var(--ink-panel); color: var(--ink-panel-text);
		--panel-muted: color-mix(in srgb, var(--ink-panel-text) 55%, transparent);
	}
	.brand { color: inherit; padding: 2px 10px; }
	.brand:hover { text-decoration: none; }
	nav { display: flex; flex-direction: column; gap: 2px; }
	.nav-label { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .12em; font-size: .85rem; color: var(--panel-muted); padding: 16px 12px 4px; }
	.sidebar a:not(.brand) {
		position: relative;
		display: flex; align-items: center; gap: 12px; padding: 9px 12px;
		border-radius: var(--radius-sm);
		color: var(--panel-muted);
		font-family: var(--display); font-weight: 700; font-size: 1.15rem;
		text-transform: uppercase; letter-spacing: .04em; line-height: 1;
	}
	.sidebar a:not(.brand) :global(.icon) { margin-top: -3px; }
	.sidebar a:not(.brand):hover { color: var(--ink-panel-text); background: rgb(255 255 255 / .05); text-decoration: none; }
	.sidebar a.on { color: var(--ink-panel-text); background: rgb(255 255 255 / .07); }
	.sidebar a.on::before { content: ''; position: absolute; left: -12px; top: 6px; bottom: 6px; width: 4px; background: #f0521c; border-radius: 0 2px 2px 0; }
	.me { margin-top: auto; display: flex; flex-direction: column; gap: 2px; border-top: 1px solid rgb(255 255 255 / .1); padding-top: 12px; }
	.avatar {
		width: 26px; height: 26px; border-radius: 50%; flex: none; margin: -4px -3px -2px;
		display: grid; place-items: center; background: #f0521c; color: #17201b;
		font-size: .85rem; letter-spacing: 0; padding-top: 2px;
	}
	.signout { align-self: flex-start; margin: 6px 0 0 6px; border: none; color: var(--panel-muted); font-size: .85rem; padding: 6px; }
	.signout:hover { background: transparent; color: var(--ink-panel-text); }
	.count {
		background: #f0521c; color: #17201b; border-radius: 3px;
		font-family: var(--display); font-size: .85rem; font-weight: 700; line-height: 1;
		padding: 2px 6px; margin-left: auto; letter-spacing: 0;
	}
	main { padding: 32px clamp(16px, 4vw, 48px) 100px; max-width: 1080px; width: 100%; min-width: 0; }
	.topbar, .tabbar { display: none; }

	@media (max-width: 820px) {
		.shell { grid-template-columns: 1fr; }
		.sidebar { display: none; }
		.topbar {
			display: flex; justify-content: space-between; align-items: center;
			position: sticky; top: 0; z-index: 10; padding: 10px 12px 10px 16px;
			background: var(--ink-panel); color: var(--ink-panel-text);
		}
		.topbar .brand { font-size: .9rem; padding: 0; }
		.iconlink { position: relative; color: inherit; padding: 6px; display: grid; }
		.iconlink .count { position: absolute; top: 0; right: -2px; }
		main { padding: 20px 16px 104px; }
		.mode-mobile { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
		.mode-mobile select { flex: 1; }
		.tabbar {
			display: grid; grid-auto-flow: column; grid-auto-columns: 1fr;
			position: fixed; bottom: 0; left: 0; right: 0; z-index: 10;
			background: color-mix(in srgb, var(--surface) 94%, transparent); backdrop-filter: blur(12px);
			border-top: 3px solid var(--rule); padding: 6px 4px calc(6px + env(safe-area-inset-bottom));
		}
		.tabbar a {
			position: relative; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 4px 0;
			color: var(--faint); font-family: var(--display); font-weight: 700; font-size: .85rem;
			text-transform: uppercase; letter-spacing: .05em; line-height: 1;
		}
		.tabbar a:hover { text-decoration: none; }
		.tabbar a.on { color: var(--text); }
		.tabbar a.on::before { content: ''; position: absolute; top: -9px; left: 25%; right: 25%; height: 3px; background: var(--accent); }
		.tabbar .count { position: absolute; top: 0; left: 56%; }
	}
</style>
