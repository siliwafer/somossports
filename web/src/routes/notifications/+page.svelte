<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import { refreshAll } from '$app/navigation';
	import { api } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
	const icon: Record<string, IconName> = { event_created: 'schedule', event_changed: 'edit', event_cancelled: 'x', weather: 'storm', ride: 'car', rsvp_reminder: 'clock' };

	async function readAll() {
		await api.post('/notifications/read', {});
		refreshAll();
	}
</script>

<svelte:head><title>{tr("Notifications · Somos Sports")}</title></svelte:head>

<div class="stack" style="max-width:720px">
	<div class="page-head"><h1>{tr("Notifications")}</h1>{#if data.unread}<button class="small" onclick={readAll}>{tr("Mark all read")}</button>{/if}</div>
	<div class="card">
		{#each data.items as n (n.id)}
			<a class="item row" class:unread={!n.read} href={n.path ?? (n.eventId ? `/events/${n.eventId}` : '#')} onclick={() => api.post('/notifications/read', { ids: [n.id] })}>
				<span class="ic"><Icon name={icon[n.kind] ?? 'bell'} size={18} /></span>
				<span class="grow"><span class="bold">{n.title}</span><br /><span class="small muted">{n.body}</span></span>
				<span class="tiny faint">{ago(n.createdAt)}</span>
			</a>
		{:else}
			<p class="empty">{tr("You're all caught up.")}</p>
		{/each}
	</div>
</div>

<style>
	.item { padding: 12px 16px; border-bottom: 1px solid var(--border); color: var(--text); align-items: flex-start; }
	.item:last-child { border-bottom: none; }
	.item:hover { background: var(--surface-2); text-decoration: none; }
	.item.unread { box-shadow: inset 4px 0 0 var(--accent); }
	.item.unread .bold::after { content: ' •'; color: var(--accent); }
	.ic { width: 34px; height: 34px; flex: none; display: grid; place-items: center; border-radius: 50%; background: var(--surface-2); color: var(--muted); }
	.unread .ic { background: var(--accent-soft); color: var(--accent); }
</style>
