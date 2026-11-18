<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { api } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';

	let { data } = $props();
	const icon: Record<string, string> = { event_created: '📅', event_changed: '✏️', event_cancelled: '🚫', weather: '⛈', ride: '🚗', rsvp_reminder: '⏰' };

	async function readAll() {
		await api.post('/notifications/read', {});
		refreshAll();
	}
</script>

<svelte:head><title>Notifications · TeamLedger</title></svelte:head>

<div class="stack" style="max-width:720px">
	<div class="row between"><h1>Notifications</h1>{#if data.unread}<button class="small" onclick={readAll}>Mark all read</button>{/if}</div>
	<div class="card">
		{#each data.items as n (n.id)}
			<a class="item row" class:unread={!n.read} href={n.eventId ? `/events/${n.eventId}` : '#'} onclick={() => api.post('/notifications/read', { ids: [n.id] })}>
				<span class="ic">{icon[n.kind] ?? '🔔'}</span>
				<span class="grow"><span class="bold">{n.title}</span><br /><span class="small muted">{n.body}</span></span>
				<span class="tiny faint">{ago(n.createdAt)}</span>
			</a>
		{:else}
			<p class="empty">You're all caught up.</p>
		{/each}
	</div>
</div>

<style>
	.item { padding: 12px 16px; border-bottom: 1px solid var(--border); color: var(--text); align-items: flex-start; }
	.item:last-child { border-bottom: none; }
	.item:hover { background: var(--surface-2); text-decoration: none; }
	.item.unread { background: color-mix(in srgb, var(--brand-soft) 50%, transparent); }
	.ic { font-size: 1.2rem; width: 28px; }
</style>
