<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import { fileSize } from '#lib/client/attach.ts';
	import { ago } from '#lib/format.ts';
	import ImportReview from '#lib/components/ImportReview.svelte';
	import type { ImportFile, ImportProject } from '#lib/types.ts';

	/**
	 * Somos Sports staff: one customer's import. Download files, post back a result (JSON, see
	 * docs/IMPORTS.md) for them to review, or apply it for them, and keep them posted. (Staff-only, English.)
	 */
	type OpsProject = ImportProject & { createdByEmail: string };
	let project = $state<OpsProject | null>(null);
	let error = $state('');
	let results = $state<Record<string, string>>({});
	let message = $state('');
	let open = $state<string | null>(null);
	let busy = $state('');

	async function load() {
		try {
			project = await api.get<OpsProject>(`/ops/imports/${page.params.id}`);
		} catch (e) {
			error = errorText(e);
		}
	}
	onMount(load);

	async function act(label: string, fn: () => Promise<OpsProject | ImportProject>) {
		error = '';
		busy = label;
		try {
			const p = await fn();
			project = 'createdByEmail' in p ? (p as OpsProject) : { ...(p as ImportProject), createdByEmail: project?.createdByEmail ?? '' };
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = '';
		}
	}
	const post = (f: ImportFile) => act(`post:${f.id}`, () => api.post<OpsProject>(`/ops/import-files/${f.id}/result`, { proposal: results[f.id] }));
	const read = (f: ImportFile) => act(`read:${f.id}`, () => api.post<OpsProject>(`/ops/import-files/${f.id}/read`));
	const status = (s: string) => act('status', () => api.post<OpsProject>(`/ops/imports/${project!.id}/status`, { status: s, message }).then((p) => ((message = ''), p)));
	const example = (f: ImportFile) =>
		JSON.stringify(
			f.kind === 'schedule'
				? { kind: 'schedule', events: [{ type: 'game', title: null, opponent: '', homeAway: null, date: 'YYYY-MM-DD', start: 'HH:MM', end: null, locationName: null, address: null, notes: null }] }
				: f.kind === 'form'
					? { kind: 'form', form: { title: '', body: null, fields: [{ label: '', type: 'text', required: false }] } }
					: { kind: 'roster', rows: [{ firstName: '', lastName: '', birthdate: 'YYYY-MM-DD', jersey: null, position: null, guardianName: null, guardianEmail: null, guardianPhone: null }] },
			null,
			2
		);
</script>

<svelte:head><title>Import · staff · Somos Sports</title></svelte:head>

<div class="stack" style="gap:16px; max-width:1100px">
	<a href="/ops/imports" class="back">← Imports</a>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if project}
		<div class="page-head">
			<div>
				<span class="small muted">{project.scope.kind} · {project.scope.name} · {project.createdBy} &lt;{project.createdByEmail}&gt;</span>
				<h1>{project.title}</h1>
			</div>
			<span class="badge brand">{project.status.replace('_', ' ')}</span>
		</div>
		{#if project.note}<div class="card pad"><b>Their notes:</b><p style="white-space:pre-wrap; margin:4px 0 0">{project.note}</p></div>{/if}

		<div class="card">
			{#each project.files as f (f.id)}
				<div class="file stack">
					<div class="row wrap" style="gap:10px">
						<span class="grow"><span class="bold">{f.name}</span><br /><span class="small muted">{f.size ? fileSize(f.size) : 'typed in'} · {f.type} · {f.kind} ({f.kindSource}) · {f.status}{f.note ? ` · ${f.note}` : ''}</span></span>
						{#if f.url}<a class="btn small" href={f.url}>Download</a>{/if}
						{#if f.status !== 'applied' && f.size}<button class="small" onclick={() => read(f)} disabled={!!busy}>{busy === `read:${f.id}` ? 'Reading…' : 'Read with Claude'}</button>{/if}
						{#if f.status === 'ready'}<button class="small" onclick={() => (open = open === f.id ? null : f.id)}>{open === f.id ? 'Close' : 'Review / apply for them'}</button>{/if}
					</div>
					{#if f.appliedSummary}<p class="small" style="margin:0">Applied: {f.appliedSummary}</p>{/if}
					{#if open === f.id && f.proposal}{#key f.id}<ImportReview file={f} {project} onchange={(p) => { act('apply', async () => p); open = null; }} />{/key}{/if}
					{#if f.status !== 'applied'}
						<details>
							<summary class="small">Post a result</summary>
							<textarea rows="8" class="mono" bind:value={results[f.id]} placeholder={example(f)}></textarea>
							<button class="small primary" onclick={() => post(f)} disabled={!results[f.id]?.trim() || !!busy}>Post for the customer to review</button>
						</details>
					{/if}
				</div>
			{/each}
		</div>

		<div class="card pad stack">
			<h2>Messages</h2>
			{#each project.messages as m (m.id)}
				<div class="small"><b>{m.staff ? 'Staff' : m.author}</b> <span class="faint">{ago(m.createdAt)}</span><p style="margin:2px 0 8px; white-space:pre-wrap">{m.body}</p></div>
			{/each}
			<textarea rows="3" bind:value={message} placeholder="Message to the customer (sent with a status change, or on its own)"></textarea>
			<div class="row wrap" style="gap:8px">
				<button class="small" disabled={!message.trim() || !!busy} onclick={() => act('msg', () => api.post<ImportProject>(`/imports/${project!.id}/messages`, { body: message }).then((p) => ((message = ''), p)))}>Send message</button>
				<span class="grow"></span>
				<button class="small" onclick={() => status('in_progress')} disabled={!!busy}>Mark in progress</button>
				<button class="small primary" onclick={() => status('done')} disabled={!!busy}>Mark done and tell them</button>
			</div>
		</div>
	{/if}
</div>

<style>
	.file { padding: 12px 16px; border-bottom: 1px solid var(--border); gap: 8px; }
	.file:last-child { border-bottom: none; }
	.mono { font-family: ui-monospace, monospace; font-size: .82rem; }
	details summary { cursor: pointer; }
</style>
