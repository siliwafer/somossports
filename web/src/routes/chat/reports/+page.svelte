<script lang="ts">
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';
	import type { MessageReport } from '#lib/types.ts';

	/** Reported messages for the people responsible: team staff, organization admins, or a teen's guardians. */
	let reports = $state<MessageReport[] | null>(null);
	let error = $state('');

	async function load() {
		try {
			reports = await api.get<MessageReport[]>('/reports');
		} catch (e) {
			error = errorText(e);
		}
	}
	async function resolve(id: string) {
		try {
			await api.del(`/reports/${id}`);
			reports = reports!.filter((r) => r.id !== id);
		} catch (e) {
			error = errorText(e);
		}
	}
	onMount(load);
</script>

<div class="card pad stack" style="height:100%; overflow:auto">
	<a href="/chat" class="small">← All chats</a>
	<h2>Reported messages</h2>
	<p class="small muted">Reports reach a team’s coaches and managers, an organization’s admins, or for a private conversation the parents of any player under 18 in it. Messages in conversations with players under 18 are never deleted, so you can always review them.</p>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#each reports ?? [] as r (r.id)}
		<div class="card pad stack">
			<span class="small muted">{r.channelName} · reported by {r.reporterName} {ago(r.createdAt)}</span>
			<blockquote><span class="bold">{r.senderName ?? 'Someone'}:</span> {r.body}</blockquote>
			<span class="small"><span class="bold">Why:</span> {r.reason}</span>
			<div class="row">
				<a class="btn small" href="/chat/{r.channelId}">Open conversation</a>
				<button class="small" onclick={() => resolve(r.id)}>Mark handled</button>
			</div>
		</div>
	{:else}
		{#if reports}<p class="empty">Nothing to review.</p>{/if}
	{/each}
</div>

<style>
	blockquote { margin: 0; padding: 8px 12px; border-left: 3px solid var(--accent); background: var(--surface-2); border-radius: var(--radius-sm); white-space: pre-wrap; }
</style>
