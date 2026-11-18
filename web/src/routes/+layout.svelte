<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api } from '#lib/client/api.ts';

	let { data, children } = $props();

	let unreadNotes = $state(0);
	let verifySent = $state(false);

	async function resendVerification() {
		try {
			await api.post('/auth/verification');
			verifySent = true;
		} catch (err) {
			alert(err instanceof Error ? err.message : 'Could not send the email');
		}
	}
	let unreadChat = $state(0);

	const nav = $derived([
		{ href: '/', label: 'Schedule', icon: '📅' },
		{ href: '/chat', label: 'Chat', icon: '💬', badge: unreadChat, hidden: !data.user?.canMessage },
		{ href: '/teams', label: 'Teams', icon: '👥' },
		{ href: '/family', label: 'Family', icon: '🏠', hidden: !data.user?.householdId },
		{ href: '/calendar', label: 'Calendar sync', icon: '🔗' }
	].filter((n) => !n.hidden));

	// Email-link pages are full-screen, signed in or not.
	const standalone = $derived(['/verify/', '/reset/', '/consent/', '/forgot'].some((p) => page.url.pathname.startsWith(p)));

	const active = (href: string) => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href));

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

<svelte:head><title>TeamLedger</title></svelte:head>

{#if data.user && !standalone}
	<div class="shell">
		<aside class="sidebar">
			<a class="brand" href="/">
				<img src="/favicon.svg" alt="" width="28" height="28" />
				<span>TeamLedger</span>
			</a>
			<nav>
				{#each nav as item (item.href)}
					<a href={item.href} class:on={active(item.href)}>
						<span class="icon" aria-hidden="true">{item.icon}</span>
						<span class="grow">{item.label}</span>
						{#if item.badge}<span class="count">{item.badge}</span>{/if}
					</a>
				{/each}
				{#each data.clubs as club (club.id)}
					<a href="/club/{club.id}" class:on={active(`/club/${club.id}`)}>
						<span class="icon" aria-hidden="true">🏢</span><span class="grow ellipsis">{club.name}</span>
					</a>
				{/each}
			</nav>
			<div class="me">
				<a href="/notifications" class="row" class:on={active('/notifications')}>
					<span aria-hidden="true">🔔</span> Notifications
					{#if unreadNotes}<span class="count">{unreadNotes}</span>{/if}
				</a>
				<a href="/settings" class="row" class:on={active('/settings')}>
					<span aria-hidden="true">⚙️</span> <span class="ellipsis">{data.user.name}</span>
				</a>
				<button class="ghost small" onclick={logout}>Sign out</button>
			</div>
		</aside>

		<header class="topbar">
			<a class="brand" href="/"><img src="/favicon.svg" alt="" width="24" height="24" /> TeamLedger</a>
			<div class="row">
				<a href="/notifications" class="iconlink" aria-label="Notifications">🔔{#if unreadNotes}<span class="count">{unreadNotes}</span>{/if}</a>
				<a href="/settings" class="iconlink" aria-label="Settings">⚙️</a>
			</div>
		</header>

		<main>
			{#if !data.user.emailVerified && !page.url.pathname.startsWith('/verify')}
				<div class="verify-banner">
					<span>Please confirm your email: we sent a link to <strong>{data.user.email}</strong>.</span>
					{#if verifySent}<span class="small">Sent. Check your inbox.</span>{:else}<button class="small" onclick={resendVerification}>Resend</button>{/if}
				</div>
			{/if}
			{@render children()}
		</main>

		<nav class="tabbar">
			{#each nav as item (item.href)}
				<a href={item.href} class:on={active(item.href)}>
					<span aria-hidden="true">{item.icon}</span>
					<span>{item.label === 'Calendar sync' ? 'Sync' : item.label}</span>
					{#if item.badge}<span class="count">{item.badge}</span>{/if}
				</a>
			{/each}
		</nav>
	</div>
{:else}
	{@render children()}
{/if}

<style>
	.verify-banner { display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap; background: var(--brand-soft); border-radius: 10px; padding: 10px 14px; margin-bottom: 18px; font-size: .9rem; }
	.shell { display: grid; grid-template-columns: 240px 1fr; min-height: 100vh; }
	.sidebar {
		position: sticky; top: 0; height: 100vh;
		display: flex; flex-direction: column; gap: 16px;
		padding: 18px 12px; border-right: 1px solid var(--border); background: var(--surface);
	}
	.brand { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 1.1rem; color: var(--text); padding: 4px 8px; }
	.brand:hover { text-decoration: none; }
	nav { display: flex; flex-direction: column; gap: 2px; }
	.sidebar a:not(.brand) {
		display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 10px;
		color: var(--text); font-weight: 500;
	}
	.sidebar a:not(.brand):hover { background: var(--surface-2); text-decoration: none; }
	.sidebar a.on { background: var(--brand-soft); color: var(--brand); font-weight: 650; }
	.icon { width: 20px; text-align: center; }
	.me { margin-top: auto; display: flex; flex-direction: column; gap: 2px; border-top: 1px solid var(--border); padding-top: 12px; }
	.count { background: var(--danger); color: white; border-radius: 999px; font-size: 0.7rem; font-weight: 700; padding: 1px 7px; margin-left: auto; }
	main { padding: 28px clamp(16px, 4vw, 40px) 100px; max-width: 1080px; width: 100%; }
	.topbar, .tabbar { display: none; }

	@media (max-width: 820px) {
		.shell { grid-template-columns: 1fr; }
		.sidebar { display: none; }
		.topbar {
			display: flex; justify-content: space-between; align-items: center;
			position: sticky; top: 0; z-index: 10; padding: 10px 16px;
			background: color-mix(in srgb, var(--surface) 88%, transparent); backdrop-filter: blur(12px);
			border-bottom: 1px solid var(--border);
		}
		.topbar .brand { font-size: 1rem; padding: 0; }
		.iconlink { position: relative; font-size: 1.2rem; padding: 4px 6px; }
		.iconlink .count { position: absolute; top: -4px; right: -6px; }
		main { padding: 16px 16px 96px; }
		.tabbar {
			display: grid; grid-auto-flow: column; grid-auto-columns: 1fr;
			position: fixed; bottom: 0; left: 0; right: 0; z-index: 10;
			background: color-mix(in srgb, var(--surface) 92%, transparent); backdrop-filter: blur(12px);
			border-top: 1px solid var(--border); padding: 6px 4px calc(6px + env(safe-area-inset-bottom));
		}
		.tabbar a { position: relative; display: flex; flex-direction: column; align-items: center; font-size: 0.7rem; color: var(--muted); gap: 2px; padding: 4px 0; }
		.tabbar a span:first-child { font-size: 1.25rem; }
		.tabbar a.on { color: var(--brand); font-weight: 700; }
		.tabbar .count { position: absolute; top: 0; left: 55%; }
	}
</style>
