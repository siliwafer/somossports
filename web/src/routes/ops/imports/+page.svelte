<script lang="ts">
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';
	import type { ImportSummary } from '#lib/types.ts';

	/** Somos Sports staff: every import, waiting ones first, and what automatic reading has cost. (Staff-only, English.) */
	type Usage = { enabled: boolean; model: string; month: number; monthlyCap: number; perImportCap: number };
	let imports = $state<ImportSummary[]>([]);
	let usage = $state<Usage | null>(null);
	let filter = $state('');
	let error = $state('');

	async function load() {
		try {
			[imports, usage] = await Promise.all([api.get<ImportSummary[]>(`/ops/imports${filter ? `?status=${filter}` : ''}`), api.get<Usage>('/ops/ai-usage')]);
		} catch (e) {
			error = errorText(e);
		}
	}
	onMount(load);
</script>

<svelte:head><title>Imports queue · Somos Sports</title></svelte:head>

<div class="stack" style="gap:16px; max-width:1000px">
	<div class="page-head">
		<div><span class="small muted">Somos Sports staff</span><h1>Imports</h1></div>
		<select bind:value={filter} onchange={load} style="width:auto">
			<option value="">Waiting first</option><option value="submitted">Submitted</option><option value="in_progress">In progress</option><option value="open">Open</option><option value="done">Done</option>
		</select>
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if usage}
		<div class="card pad row wrap small" style="gap:16px">
			<span><b>Automatic reading:</b> {usage.enabled ? `on (${usage.model})` : 'off (no ANTHROPIC_API_KEY)'}</span>
			<span><b>This month:</b> ${usage.month.toFixed(2)} of ${usage.monthlyCap.toFixed(2)}</span>
			<span><b>Per import:</b> ${usage.perImportCap.toFixed(2)}</span>
		</div>
	{/if}
	<div class="card">
		{#each imports as i (i.id)}
			<a class="line row wrap" href="/ops/imports/{i.id}">
				<span class="grow"><span class="bold">{i.scope.name}</span> · {i.title}<br /><span class="small muted">{i.createdBy} &lt;{i.createdByEmail}&gt; · {i.files} files · {ago(i.updatedAt)}</span></span>
				{#if i.waiting}<span class="badge accent">{i.waiting} waiting</span>{/if}
				{#if i.ready}<span class="badge">{i.ready} with customer</span>{/if}
				<span class="badge {i.status === 'done' ? 'ok' : i.status === 'submitted' ? 'warn' : 'brand'}">{i.status.replace('_', ' ')}</span>
			</a>
		{:else}
			<p class="pad muted">Nothing here.</p>
		{/each}
	</div>
</div>

<style>
	.line { padding: 12px 16px; border-bottom: 1px solid var(--border); gap: 10px; color: var(--text); }
	.line:last-child { border-bottom: none; }
	a.line:hover { text-decoration: none; background: var(--surface-2); }
</style>
