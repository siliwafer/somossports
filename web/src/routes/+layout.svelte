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
	const standalone = $derived(['/verify/', '/reset/', '/consent/', '/forgot', '/welcome', '/l/', '/r/', '/t/'].some((p) => page.url.pathname.startsWith(p)));
	const orgs = $derived(data.roles?.orgs ?? []);
	$effect(() => loadMode(orgs.map((o) => o.id)));
	const modeName = $derived(orgs.find((o) => o.id === mode.orgId)?.name ?? null);

	const active = (href: string, also: string[] = []) =>
		href === '/' ? page.url.pathname === '/' : [href, ...also].some((h) => page.url.pathname.startsWith(h));

	// Signed in: the browser tab shows the app icon they picked; signed out, the classic one.
	$effect(() => {
		const icon = data.user?.appIcon && data.user.appIcon !== 'classic' ? `/icons/${data.user.appIcon}.svg` : null;
		for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')) {
			link.dataset.original ??= link.getAttribute('href') ?? '';
			link.href = icon ?? link.dataset.original;
			if (icon) link.type = 'image/svg+xml';
		}
	});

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

	async function stopViewing() {
		const id = data.viewingAs?.id;
		await api.del('/ops/view-as');
		window.location.href = id ? `/ops/accounts/${id}` : '/ops';
	}

	async function logout() {
		await api.post('/auth/logout');
		await goto('/login', { refreshAll: true });
	}
</script>

<svelte:head><title>{tr("Somos Sports")}</title></svelte:head>

{#if data.user && !standalone}
	<div class="shell">
		<aside class="sidebar">
			<a class="brand" href="/"><Logo size={38} /></a>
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
						{#if item.badge}<span class="count-dot">{item.badge}</span>{/if}
					</a>
				{/each}
				{#if data.clubs.length}<div class="nav-label">{tr("Clubs")}</div>{/if}
				{#each data.clubs as club (club.id)}
					<a href="/club/{club.id}" class:on={active(`/club/${club.id}`)}>
						<Icon name="club" size={20} /><span class="grow ellipsis">{club.name}</span>
					</a>
				{/each}
				{#if data.ops}
					<div class="nav-label">Somos Sports</div>
					<a href="/ops" class:on={active("/ops")}><Icon name="shieldcheck" size={20} /><span class="grow">Staff console</span></a>
				{/if}
			</nav>
			<div class="me">
				<a href="/notifications" class:on={active('/notifications')}>
					<Icon name="bell" size={20} /><span class="grow">{tr("Notifications")}</span>
					{#if unreadNotes}<span class="count-dot">{unreadNotes}</span>{/if}
				</a>
				<a href="/me" class:on={active('/me')}>
					<span class="avatar" aria-hidden="true">{data.user.name.split(' ').map((w: string) => w[0]).slice(0, 2).join('')}</span>
					<span class="grow ellipsis">{data.user.name}</span>
				</a>
				<button class="signout" onclick={logout}><Icon name="out" size={16} /> {tr("Sign out")}</button>
			</div>
		</aside>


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
			{#if data.viewingAs}
				<div class="viewas-banner">
					<span class="grow">Viewing as <strong>{data.viewingAs.name}</strong>, read-only. Nothing you do here is saved.</span>
					<button class="small" onclick={stopViewing}>Stop viewing</button>
				</div>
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
					<span class="ti"><Icon name={item.icon} size={22} />{#if item.badge}<span class="count-dot">{item.badge}</span>{/if}</span>
					<span>{item.label}</span>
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
		background: var(--brand-soft); border-radius: var(--radius-sm);
		padding: 12px 14px; margin-bottom: 22px; font-size: .9rem;
	}
	.shell { display: grid; grid-template-columns: 248px 1fr; min-height: 100vh; }
	.mode { display: flex; flex-direction: column; gap: 6px; padding: 0 10px; font-size: .8rem; color: var(--panel-muted); text-transform: uppercase; letter-spacing: .14em; font-family: var(--display); font-weight: 700; }
	.mode select { background: #141923; color: var(--ink-panel-text); border-color: #1e2532; font-family: var(--font); text-transform: none; letter-spacing: 0; font-weight: 500; }
	.mode-mobile { display: none; }
	.viewas-banner { position: sticky; top: 0; z-index: 50; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; background: var(--warn-soft); color: var(--warn); border: 1px solid currentColor; border-radius: var(--radius-sm); padding: 10px 14px; margin-bottom: 18px; font-size: .92rem; }
	.viewas-banner strong { color: var(--text); }
	.mode-banner { display: flex; align-items: center; gap: 8px; background: var(--brand-soft); color: var(--text); border-radius: var(--radius-sm); padding: 8px 12px; margin-bottom: 18px; font-size: .9rem; }

	/* The scoreboard: always midnight, in both themes. */
	.sidebar {
		position: sticky; top: 0; height: 100vh;
		display: flex; flex-direction: column; gap: 22px;
		padding: 22px 14px 16px;
		background: var(--ink-panel); color: var(--ink-panel-text);
		--panel-muted: #8b93a5;
	}
	.brand { color: inherit; padding: 2px 10px; }
	.brand:hover { text-decoration: none; }
	nav { display: flex; flex-direction: column; gap: 4px; }
	.nav-label { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .14em; font-size: .85rem; color: var(--panel-muted); padding: 16px 12px 4px; }
	.sidebar a:not(.brand) {
		position: relative;
		display: flex; align-items: center; gap: 12px; padding: 11px 12px;
		border-radius: 12px;
		color: var(--panel-muted);
		font-family: var(--display); font-weight: 700; font-size: 1.1rem;
		text-transform: uppercase; letter-spacing: .08em; line-height: 1;
	}
	.sidebar a:not(.brand) :global(.icon) { margin-top: -2px; }
	.sidebar a:not(.brand):hover { color: #fff; background: #141923; text-decoration: none; }
	.sidebar a.on { color: #8296ff; background: #1e2532; }
	.me { margin-top: auto; display: flex; flex-direction: column; gap: 4px; border-top: 1px solid #1d2330; padding-top: 12px; }
	.avatar {
		width: 28px; height: 28px; border-radius: 8px; flex: none; margin: -5px -3px -3px;
		display: grid; place-items: center; background: #3e5afd; color: #fff;
		font-style: italic; font-weight: 800; font-size: .95rem; letter-spacing: 0;
	}
	.signout { align-self: flex-start; margin: 6px 0 0 6px; border: none; background: transparent; color: var(--panel-muted); font-size: .9rem; padding: 6px; }
	.signout:hover { background: transparent; color: #fff; }
	.sidebar .count-dot { margin-left: auto; }
	main { padding: 36px clamp(16px, 4vw, 48px) 100px; max-width: 1080px; width: 100%; min-width: 0; }
	.tabbar { display: none; }

	@media (max-width: 820px) {
		.shell { grid-template-columns: 1fr; }
		.sidebar { display: none; }
		main { padding: calc(24px + env(safe-area-inset-top)) 16px calc(112px + env(safe-area-inset-bottom)); }
		.mode-mobile { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; }
		.mode-mobile select { flex: 1; }
		/* A floating scoreboard: the chosen tab lifts out as a tile. */
		.tabbar {
			display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 4px;
			position: fixed; left: 14px; right: 14px; bottom: calc(10px + env(safe-area-inset-bottom)); z-index: 10;
			background: var(--tab); border: 1px solid color-mix(in srgb, var(--tab-on) 40%, transparent); border-radius: 22px; padding: 6px;
			box-shadow: 0 10px 30px rgb(10 13 21 / .18);
		}
		.tabbar a {
			display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 9px 0 8px; border-radius: 16px;
			color: var(--tab-text); font-family: var(--display); font-weight: 700; font-size: .85rem;
			text-transform: uppercase; letter-spacing: .1em; line-height: 1;
		}
		.tabbar a:hover { text-decoration: none; }
		.tabbar a.on { color: var(--brand); background: var(--tab-on); }
		.ti { position: relative; display: grid; }
		.tabbar .count-dot { position: absolute; top: -8px; left: 13px; min-width: 20px; height: 20px; font-size: .75rem; padding: 0 5px; box-shadow: 0 0 0 2px var(--tab); }
	}
	@media (max-width: 820px) and (prefers-color-scheme: dark) {
		.tabbar a.on { color: var(--brand-text); }
	}
</style>
