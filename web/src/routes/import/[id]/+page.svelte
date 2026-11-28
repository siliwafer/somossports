<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import { fileSize } from '#lib/client/attach.ts';
	import { ago } from '#lib/format.ts';
	import Icon from '#lib/components/Icon.svelte';
	import ImportReview from '#lib/components/ImportReview.svelte';
	import type { ImportFile, ImportKind, ImportProject } from '#lib/types.ts';

	/** One import: upload, check what we read, apply it, or send the rest to Somos Sports. */
	let project = $state<ImportProject | null>(null);
	let error = $state('');
	let uploading = $state<string[]>([]);
	let dragging = $state(false);
	let picker: HTMLInputElement | undefined = $state();
	let pasted = $state('');
	let showPaste = $state(false);
	let note = $state('');
	let sendNote = $state('');
	let message = $state('');
	let open = $state<string | null>(null);

	async function load() {
		try {
			project = await api.get<ImportProject>(`/imports/${page.params.id}`);
			note = project.note ?? '';
		} catch (e) {
			error = errorText(e);
		}
	}
	onMount(() => {
		load();
		// While Claude reads something, check back every few seconds.
		const timer = setInterval(() => project?.files.some((f) => f.status === 'reading') && load(), 3000);
		return () => clearInterval(timer);
	});

	const set = (p: ImportProject) => (project = p);

	const toBase64 = (file: Blob) =>
		new Promise<string>((resolve, reject) => {
			const r = new FileReader();
			r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
			r.onerror = () => reject(r.error);
			r.readAsDataURL(file);
		});

	async function upload(files: FileList | File[]) {
		error = '';
		for (const file of Array.from(files)) {
			uploading = [...uploading, file.name];
			try {
				const p = await api.post<ImportProject>(`/imports/${project!.id}/files`, { name: file.name, type: file.type, data: await toBase64(file) });
				project = p;
				const added = p.files.at(-1);
				if (added?.status === 'ready') open = added.id;
			} catch (e) {
				error = `${file.name}: ${errorText(e)}`;
			} finally {
				uploading = uploading.filter((n) => n !== file.name);
			}
		}
	}

	async function addPasted() {
		if (!pasted.trim()) return;
		await upload([new File([pasted], 'pasted.tsv', { type: 'text/tab-separated-values' })]);
		pasted = '';
		showPaste = false;
	}

	async function typeIn(kind: 'roster' | 'schedule' | 'form') {
		try {
			project = await api.post<ImportProject>(`/imports/${project!.id}/typed`, { kind });
			open = project.files.at(-1)?.id ?? null;
		} catch (e) {
			error = errorText(e);
		}
	}

	async function saveNote() {
		if ((project?.note ?? '') === note) return;
		try {
			project = await api.patch<ImportProject>(`/imports/${project!.id}`, { note });
		} catch (e) {
			error = errorText(e);
		}
	}

	async function remove(f: ImportFile) {
		if (!confirm(tr("Remove {0}?", [f.name]))) return;
		try {
			project = await api.del<ImportProject>(`/imports/files/${f.id}`);
		} catch (e) {
			error = errorText(e);
		}
	}

	async function setKind(f: ImportFile, kind: ImportKind) {
		try {
			project = await api.patch<ImportProject>(`/imports/files/${f.id}`, { kind });
		} catch (e) {
			error = errorText(e);
		}
	}

	async function submit() {
		error = '';
		try {
			project = await api.post<ImportProject>(`/imports/${project!.id}/submit`, { note: sendNote });
			sendNote = '';
		} catch (e) {
			error = errorText(e);
		}
	}

	async function send(e: SubmitEvent) {
		e.preventDefault();
		try {
			project = await api.post<ImportProject>(`/imports/${project!.id}/messages`, { body: message });
			message = '';
		} catch (err) {
			error = errorText(err);
		}
	}

	const kindLabel: Record<ImportKind, string> = { roster: tr("Roster"), schedule: tr("Schedule"), form: tr("Form"), contacts: tr("Contacts"), payments: tr("Payments"), other: tr("Other") };
	const waiting = $derived(project?.files.filter((f) => f.status === 'received' || f.status === 'failed') ?? []);
	const statusLabel = (s: ImportProject['status']) => ({ open: tr("In progress"), submitted: tr("With Somos Sports"), in_progress: tr("Somos Sports is working on it"), done: tr("Done") })[s];
</script>

<svelte:head><title>{tr("{0} · Somos Sports", [project?.title ?? tr("Bring your data")])}</title></svelte:head>

<div class="stack" style="gap:18px; max-width:1100px">
	<a href="/import" class="back">{tr("← Bring your data")}</a>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if project}
		<div class="page-head">
			<div>
				<span class="small muted">{project.scope.name}</span>
				<h1>{project.title}</h1>
			</div>
			<span class="badge {project.status === 'done' ? 'ok' : project.status === 'open' ? '' : 'brand'}">{statusLabel(project.status)}</span>
		</div>

		<!-- Upload -->
		<section
			class="drop card pad stack"
			class:dragging
			aria-label={tr("Upload files")}
			ondragover={(e) => { e.preventDefault(); dragging = true; }}
			ondragleave={() => (dragging = false)}
			ondrop={(e) => { e.preventDefault(); dragging = false; if (e.dataTransfer?.files.length) upload(e.dataTransfer.files); }}
		>
			<input type="file" multiple hidden bind:this={picker} onchange={(e) => { const t = e.currentTarget; if (t.files?.length) upload(t.files).then(() => (t.value = '')); }} />
			<div class="row wrap" style="gap:14px">
				<Icon name="upload" size={28} />
				<div class="grow">
					<p class="bold" style="margin:0">{tr("Drop files here, or choose them")}</p>
					<p class="small muted" style="margin:0">{tr("Spreadsheets, exports from other apps, calendars, PDFs, photos of paper forms: anything up to 15 MB each.")}</p>
				</div>
				<button class="primary" onclick={() => picker?.click()}>{tr("Choose files")}</button>
			</div>
			{#if uploading.length}<p class="small muted">{tr("Uploading {0}…", [uploading.join(', ')])}</p>{/if}
			<div class="row wrap small" style="gap:8px">
				<span class="muted">{tr("Or:")}</span>
				<button class="small ghost" onclick={() => (showPaste = !showPaste)}>{tr("Paste from a spreadsheet")}</button>
				<button class="small ghost" onclick={() => typeIn('roster')}>{tr("Type in a roster")}</button>
				<button class="small ghost" onclick={() => typeIn('schedule')}>{tr("Type in a schedule")}</button>
				<button class="small ghost" onclick={() => typeIn('form')}>{tr("Build a form")}</button>
			</div>
			{#if showPaste}
				<textarea rows="6" bind:value={pasted} placeholder={tr("Copy the rows with their headings from Excel, Numbers or Google Sheets and paste them here.")}></textarea>
				<button class="small" style="align-self:flex-start" onclick={addPasted} disabled={!pasted.trim()}>{tr("Read it")}</button>
			{/if}
			<p class="tiny muted">
				{project.autoRead
					? tr("We read spreadsheets and calendars straight away, and simple documents and photos within a minute. Anything else waits for our team.")
					: tr("We read spreadsheets and calendars straight away. Anything else waits for our team.")}
			</p>
		</section>

		<!-- Files -->
		{#if project.files.length}
			<section class="stack">
				<h2>{tr("Files")} <span class="faint">{project.files.length}</span></h2>
				<div class="card">
					{#each project.files as f (f.id)}
						<div class="file">
							<div class="row wrap head">
								<Icon name={f.size ? 'note' : 'edit'} size={20} />
								<span class="grow name">
									<span class="bold">{f.name}</span>
									<span class="small muted">{f.size ? fileSize(f.size) : tr("Typed in")}{f.note ? ` · ${f.note}` : ''}</span>
								</span>
								{#if f.status === 'ready' || f.status === 'applied'}
									<span class="badge brand">{kindLabel[f.kind]}</span>
								{:else}
									<select class="kind" value={f.kind} onchange={(e) => setKind(f, e.currentTarget.value as ImportKind)} aria-label={tr("What is this?")}>
										{#each Object.entries(kindLabel) as [k, label] (k)}<option value={k}>{label}</option>{/each}
									</select>
								{/if}
								{#if f.status === 'reading'}<span class="badge">{tr("Reading…")}</span>
								{:else if f.status === 'ready'}<button class="small primary" onclick={() => (open = open === f.id ? null : f.id)}>{open === f.id ? tr("Close") : tr("Review")}</button>
								{:else if f.status === 'applied'}<span class="badge ok">{tr("Added")}</span>
								{:else if f.status === 'queued'}<span class="badge brand">{tr("With Somos Sports")}</span>
								{:else}<span class="badge">{tr("Waiting")}</span>{/if}
								{#if f.url}<a class="icon ghost btn" href={f.url} aria-label={tr("Download")}><Icon name="download" size={16} /></a>{/if}
								{#if f.status !== 'applied'}<button class="icon ghost" aria-label={tr("Remove")} onclick={() => remove(f)}><Icon name="x" size={16} /></button>{/if}
							</div>
							{#if f.status === 'applied' && f.appliedSummary}<p class="small ok-text">{f.appliedSummary}</p>{/if}
							{#if f.familiesTeamId}<a class="btn small" href="/teams/{f.familiesTeamId}/families">{tr("Link families to their accounts")} ›</a>{/if}
							{#if open === f.id && f.status === 'ready' && f.proposal}
								{#key f.id + f.proposal.kind}<ImportReview file={f} {project} onchange={(p) => { set(p); open = null; }} />{/key}
							{/if}
						</div>
					{/each}
				</div>
			</section>
		{/if}

		<!-- Notes and handing over -->
		<section class="grid-2 lower">
			<div class="card pad stack">
				<h2>{tr("Notes for our team")}</h2>
				<textarea rows="5" bind:value={note} onblur={saveNote} placeholder={tr("Which app you’re coming from, what matters most, anything to skip…")}></textarea>
				<p class="tiny muted">{tr("Saved when you click away.")}</p>
			</div>
			<div class="card pad stack">
				<h2>{tr("Send the rest to us")}</h2>
				{#if waiting.length}
					<p class="small">{tr("{0} files are waiting. Our team reads them and either puts them in for you or sends them back here to check.", [waiting.length])}</p>
					<textarea rows="2" bind:value={sendNote} placeholder={tr("Anything we should know (optional)")}></textarea>
					<button class="primary" style="align-self:flex-start" onclick={submit}>{tr("Send to the Somos Sports team")}</button>
				{:else if project.status === 'submitted' || project.status === 'in_progress'}
					<p class="small">{tr("Our team has your files. You’ll get a notification when there’s something to check.")}</p>
				{:else}
					<p class="small muted">{tr("Nothing is waiting. Files we can’t read show up here to send to us.")}</p>
				{/if}
			</div>
		</section>

		<!-- Messages -->
		<section class="card pad stack">
			<h2>{tr("Messages")}</h2>
			{#each project.messages as m (m.id)}
				<div class="msg" class:staff={m.staff}>
					<span class="small bold">{m.staff ? tr("Somos Sports team") : m.author}</span> <span class="tiny faint">{ago(m.createdAt)}</span>
					<p>{m.body}</p>
				</div>
			{:else}
				<p class="small muted">{tr("Questions about your data? Ask here and our team will answer.")}</p>
			{/each}
			<form class="row" onsubmit={send}>
				<input class="grow" bind:value={message} placeholder={tr("Write a message")} maxlength="4000" />
				<button class="small" disabled={!message.trim()}>{tr("Send")}</button>
			</form>
		</section>
	{/if}
</div>

<style>
	.drop { border-style: dashed; border-width: 2px; }
	.drop.dragging { background: var(--brand-soft); border-color: var(--brand); }
	.file { padding: 12px 16px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 10px; }
	.file:last-child { border-bottom: none; }
	.head { gap: 10px; }
	.name { display: flex; flex-direction: column; min-width: 0; }
	.name .bold { overflow-wrap: anywhere; }
	.kind { width: auto; min-height: 0; padding: 3px 6px; font-size: .82rem; }
	.lower { align-items: start; }
	@media (max-width: 760px) { .lower { grid-template-columns: 1fr; } }
	.msg { padding: 8px 12px; background: var(--surface-2); border-radius: var(--radius-sm); }
	.msg.staff { background: var(--brand-soft); }
	.msg p { margin: 4px 0 0; white-space: pre-wrap; }
	.ok-text { color: var(--ok); margin: 0; }
</style>
