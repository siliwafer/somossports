<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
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
	<a href="/chat" class="small">{tr("← All chats")}</a>
	<h2>{tr("Reported messages")}</h2>
	<p class="small muted">{tr("Reports reach a team’s coaches and managers, an organization’s admins, or for a private conversation the parents of any player under 18 in it. Messages in conversations with players under 18 are never deleted, so you can always review them.")}</p>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#each reports ?? [] as r (r.id)}
		<div class="card pad stack">
			<span class="small muted">{tr("{0} · reported by {1} {2}", [r.channelName, r.reporterName, ago(r.createdAt)])}</span>
			<blockquote><span class="bold">{r.senderName ?? tr("Someone")}:</span> {r.body}</blockquote>
			<span class="small"><span class="bold">{tr("Why:")}</span> {r.reason}</span>
			<div class="row">
				<a class="btn small" href="/chat/{r.channelId}">{tr("Open conversation")}</a>
				<button class="small" onclick={() => resolve(r.id)}>{tr("Mark handled")}</button>
			</div>
		</div>
	{:else}
		{#if reports}<p class="empty">{tr("Nothing to review.")}</p>{/if}
	{/each}
</div>

<style>
	blockquote { margin: 0; padding: 8px 12px; border-left: 3px solid var(--accent); background: var(--surface-2); border-radius: var(--radius-sm); white-space: pre-wrap; }
</style>
