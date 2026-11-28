<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';
	import Icon from '#lib/components/Icon.svelte';
	import type { ImportProject, ImportScope, ImportSummary } from '#lib/types.ts';

	/** Bring your data: start an import for a team, club or organization you run, or open one. */
	let scopes = $state<ImportScope[]>([]);
	let imports = $state<ImportSummary[]>([]);
	let ops = $state(false);
	let loaded = $state(false);
	let scope = $state('');
	let title = $state('');
	let error = $state('');

	onMount(async () => {
		try {
			const r = await api.get<{ scopes: ImportScope[]; imports: ImportSummary[]; ops: boolean }>('/imports');
			scopes = r.scopes;
			imports = r.imports;
			ops = r.ops;
			scope = scopes[0] ? `${scopes[0].kind}:${scopes[0].id}` : '';
		} catch (e) {
			error = errorText(e);
		}
		loaded = true;
	});

	async function start(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const [scopeKind, scopeId] = scope.split(':');
		try {
			const p = await api.post<ImportProject>('/imports', { scopeKind, scopeId, title });
			goto(`/import/${p.id}`);
		} catch (err) {
			error = errorText(err);
		}
	}
	const statusLabel = (s: ImportSummary['status']) => ({ open: tr("In progress"), submitted: tr("With Somos Sports"), in_progress: tr("Somos Sports is working on it"), done: tr("Done") })[s];
	const kindLabel = (k: ImportScope['kind']) => ({ team: tr("Team"), club: tr("Club"), org: tr("Organization") })[k];
</script>

<svelte:head><title>{tr("Bring your data · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:18px; max-width:860px">
	<div class="page-head">
		<div>
			<h1>{tr("Bring your data")}</h1>
			<p class="muted">{tr("Moving from another app, a spreadsheet or a notebook? Upload whatever you have. We read rosters, schedules and forms for you to check, and our team handles the rest.")}</p>
		</div>
		{#if ops}<a class="btn small" href="/ops/imports">{tr("Staff queue")}</a>{/if}
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}

	{#if loaded && !scopes.length}
		<div class="card pad stack">
			<p>{tr("Imports are for the people who run a team, club or league. Start a team on the Me page, or ask your club or league to add you, then come back here.")}</p>
		</div>
	{:else if scopes.length}
		<form class="card pad stack" onsubmit={start}>
			<h2>{tr("Start an import")}</h2>
			<div class="grid-2">
				<label class="field">{tr("For")}
					<select bind:value={scope}>{#each scopes as s (s.kind + s.id)}<option value="{s.kind}:{s.id}">{s.name} · {kindLabel(s.kind)}</option>{/each}</select>
				</label>
				<label class="field">{tr("Name (optional)")} <input bind:value={title} placeholder={tr("Fall season from our old app")} maxlength="120" /></label>
			</div>
			<div class="steps small muted">
				<span><b>1</b> {tr("Upload files or paste from a spreadsheet")}</span>
				<span><b>2</b> {tr("Check what we found")}</span>
				<span><b>3</b> {tr("Apply it, or send us the rest")}</span>
			</div>
			<button class="primary" style="align-self:flex-start"><Icon name="upload" size={16} /> {tr("Start")}</button>
		</form>
	{/if}

	{#if imports.length}
		<section class="stack">
			<h2>{tr("Your imports")}</h2>
			<div class="card">
				{#each imports as i (i.id)}
					<a class="line row" href="/import/{i.id}">
						<span class="grow"><span class="bold">{i.title}</span><br /><span class="small muted">{i.scope.name} · {tr("{0} files", [i.files])} · {ago(i.updatedAt)}</span></span>
						{#if i.ready}<span class="badge accent">{tr("{0} to review", [i.ready])}</span>{/if}
						<span class="badge {i.status === 'done' ? 'ok' : i.status === 'open' ? '' : 'brand'}">{statusLabel(i.status)}</span>
					</a>
				{/each}
			</div>
		</section>
	{/if}
</div>

<style>
	.line { padding: 12px 16px; border-bottom: 1px solid var(--border); gap: 10px; color: var(--text); }
	.line:last-child { border-bottom: none; }
	a.line:hover { text-decoration: none; background: var(--surface-2); }
	.steps { display: flex; gap: 18px; flex-wrap: wrap; }
	.steps b { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--brand-soft); color: var(--brand); margin-right: 4px; font-size: .75rem; }
</style>
