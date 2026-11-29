<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { AUTO_FIELDS, fromEditor, placedIds, questions, toEditor } from '#lib/formdoc.ts';
	import FormDoc from './FormDoc.svelte';
	import Icon from './Icon.svelte';
	import type { Form, FormField } from '#lib/types.ts';

	/**
	 * Write a form the way it should read once signed. Blanks go right in the sentences as
	 * [[Field name]]; each one fills in to exactly what the family writes. Fields not in the
	 * text are asked after it.
	 */
	let {
		form = null,
		scope = {},
		start = null
	}: {
		/** Editing this form. */
		form?: Form | null;
		/** Or making a new one for a team or league. */
		scope?: { teamId?: string; leagueId?: string; kind?: Form['kind'] };
		/** Starting text for a new one (the built-in waiver or medical form). */
		start?: { title: string; body: string; fields: FormField[] } | null;
	} = $props();

	type EField = FormField & { fromText?: boolean };
	// The editor starts from these once; it doesn't follow later changes to the props.
	const seed = untrack(() => form ?? start);
	let title = $state(seed?.title ?? '');
	let fields = $state<EField[]>((seed?.fields ?? []).map((f) => ({ ...f })));
	let text = $state(toEditor(seed?.body ?? '', seed?.fields ?? [], tr));
	let error = $state('');
	let busy = $state(false);
	let area = $state<HTMLTextAreaElement>();

	const TYPES: { id: FormField['type']; label: string }[] = [
		{ id: 'text', label: 'Short answer' },
		{ id: 'longtext', label: 'Long answer' },
		{ id: 'date', label: 'Date' },
		{ id: 'yesno', label: 'Yes or no' },
		{ id: 'checkbox', label: 'Checkbox (I agree)' }
	];

	/** New [[labels]] typed in the text become fields as soon as they're closed. */
	function sync() {
		const r = fromEditor(text, fields, tr);
		for (const f of r.fields.slice(fields.length)) fields.push({ ...f, fromText: true });
	}
	const stored = $derived(fromEditor(text, fields, tr));
	const placed = $derived(new Set(placedIds(stored.body, stored.fields)));
	// A field the text made and no longer uses goes away; one added on purpose stays as a question.
	const kept = $derived(fields.filter((f) => !f.fromText || placed.has(f.id)));
	const asked = $derived(questions(stored.body, kept));

	function insert(token: string) {
		const el = area;
		const at = el ? el.selectionStart : text.length;
		const end = el ? el.selectionEnd : text.length;
		const before = text.slice(0, at);
		const pad = before && !/\s$/.test(before) ? ' ' : '';
		text = `${before}${pad}${token}${text.slice(end)}`;
		sync();
		requestAnimationFrame(() => {
			el?.focus();
			const pos = at + pad.length + token.length;
			el?.setSelectionRange(pos, pos);
		});
	}

	let adding = $state<{ label: string; type: FormField['type']; required: boolean; where: 'text' | 'after' } | null>(null);
	function addField(e: SubmitEvent) {
		e.preventDefault();
		const a = adding!;
		const label = a.label.trim();
		if (!label) return;
		if (fields.some((f) => f.label.trim().toLowerCase() === label.toLowerCase()) || AUTO_FIELDS.some((x) => tr(x.label).toLowerCase() === label.toLowerCase())) {
			error = tr("There's already a field called “{0}”.", [label]);
			return;
		}
		error = '';
		let n = fields.length + 1;
		while (fields.some((f) => f.id === `q${n}`)) n++;
		fields.push({ id: `q${n}`, label, type: a.type, required: a.required });
		if (a.where === 'text') insert(`[[${label}]]`);
		adding = null;
	}

	function rename(f: EField, next: string) {
		const old = f.label;
		f.label = next;
		if (old.trim()) text = text.split(`[[${old}]]`).join(`[[${next}]]`);
	}
	function remove(f: EField) {
		fields = fields.filter((x) => x !== f);
		text = text.split(`[[${f.label}]]`).join('');
	}

	const sample = $derived<Record<string, string>>({ player: tr('Mia Rivera'), birthdate: tr('March 4, 2015'), team: tr('Your team'), signer: tr('Ana Rivera'), date: new Date().toLocaleDateString() });

	async function save() {
		error = '';
		if (!title.trim()) return (error = tr("Give the form a title"));
		const dupe = kept.find((f, i) => kept.findIndex((x) => x.label.trim().toLowerCase() === f.label.trim().toLowerCase()) !== i);
		if (dupe) return (error = tr("Two fields are called “{0}”. Give each its own name.", [dupe.label]));
		busy = true;
		try {
			const body = { title: title.trim(), body: stored.body, fields: kept.map(({ id, label, type, required }) => ({ id, label: label.trim(), type, required })) };
			const saved = form
				? await api.patch<Form>(`/forms/${form.id}`, body)
				: scope.teamId
					? await api.post<Form>(`/teams/${scope.teamId}/forms`, { ...body, kind: scope.kind ?? 'custom' })
					: await api.post<Form>(`/leagues/${scope.leagueId}/forms`, { ...body, kind: scope.kind ?? 'custom' });
			goto(`/forms/${saved.id}`);
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="stack" style="gap:16px">
	{#if error}<div class="error-box">{error}</div>{/if}
	<label class="field">{tr("Title")} <input bind:value={title} maxlength="120" placeholder={tr("e.g. Travel consent")} /></label>

	<div class="cols">
		<div class="stack">
			<div class="row between wrap" style="gap:6px">
				<span class="bold">{tr("Text")}</span>
				<span class="small muted">{tr("Put a blank right in the sentence; it fills in to fit the answer.")}</span>
			</div>
			<div class="row wrap tools">
				<span class="small muted">{tr("Fills in by itself:")}</span>
				{#each AUTO_FIELDS as a (a.id)}<button type="button" class="chip" onclick={() => insert(`[[${tr(a.label)}]]`)}>{tr(a.label)}</button>{/each}
			</div>
			<textarea bind:this={area} bind:value={text} oninput={sync} rows="16" spellcheck="true"
				placeholder={tr("I, [[Signer name]], give permission for [[Player name]] to travel with [[Team]]. In an emergency, call [[Emergency phone]].")}></textarea>
			<p class="small muted">{tr("[[Name]] adds a blank. A blank line starts a new paragraph, # starts a heading and - starts a bullet.")}</p>

			<div class="row between wrap">
				<span class="bold">{tr("Fields")}</span>
				<button type="button" class="small" onclick={() => (adding = { label: '', type: 'text', required: true, where: 'text' })}><Icon name="plus" size={14} /> {tr("Add a field")}</button>
			</div>
			{#if adding}
				<form class="card pad stack" onsubmit={addField}>
					<label class="field">{tr("Name")} <input bind:value={adding.label} placeholder={tr("e.g. Emergency phone")} maxlength="120" /></label>
					<div class="row wrap" style="gap:10px">
						<label class="field grow">{tr("Kind")} <select bind:value={adding.type}>{#each TYPES as ty (ty.id)}<option value={ty.id}>{tr(ty.label)}</option>{/each}</select></label>
						<label class="field grow">{tr("Where")} <select bind:value={adding.where}><option value="text">{tr("In the text, where the cursor is")}</option><option value="after">{tr("As a question after the text")}</option></select></label>
					</div>
					<label class="row small" style="gap:6px"><input type="checkbox" bind:checked={adding.required} style="width:auto" /> {tr("Required")}</label>
					<div class="row" style="gap:8px"><button class="primary small">{tr("Add")}</button><button type="button" class="small ghost" onclick={() => (adding = null)}>{tr("Cancel")}</button></div>
				</form>
			{/if}
			{#if kept.length}
				<div class="card">
					{#each kept as f (f.id)}
						<div class="frow">
							<div class="row" style="gap:6px">
								<input class="grow" value={f.label} onchange={(e) => rename(f, e.currentTarget.value.trim() || f.label)} aria-label={tr("Field name")} />
								<button type="button" class="icon ghost" aria-label={tr("Remove field")} onclick={() => remove(f)}><Icon name="x" size={14} /></button>
							</div>
							<div class="row wrap opts">
								<select bind:value={f.type} aria-label={tr("Kind")}>{#each TYPES as ty (ty.id)}<option value={ty.id}>{tr(ty.label)}</option>{/each}</select>
								<label class="row small" style="gap:4px"><input type="checkbox" bind:checked={f.required} /> {tr("Required")}</label>
								<span class="small muted">{placed.has(f.id) ? tr("In the text") : tr("After the text")}</span>
							</div>
						</div>
					{/each}
				</div>
			{:else}
				<p class="small muted">{tr("No fields yet. Families will just read it and sign.")}</p>
			{/if}
		</div>

		<div class="stack">
			<span class="bold">{tr("Preview")}</span>
			<div class="card pad paper stack">
				<h2 style="margin:0">{title || tr("Untitled form")}</h2>
				<FormDoc body={stored.body} fields={kept} values={sample} />
				{#each asked as f (f.id)}
					<div class="q">
						{#if f.type === 'checkbox'}<span class="box"></span> {f.label}{f.required ? ' *' : ''}
						{:else}<span class="small muted">{f.label}{f.required ? ' *' : ''}</span><div class="ans">{tr(TYPES.find((ty) => ty.id === f.type)!.label)}</div>{/if}
					</div>
				{/each}
				<div class="sig"><span class="small muted">{tr("Signature")}</span><div class="sigline">{sample.signer}</div></div>
			</div>
			<p class="small muted">{tr("Shown with sample names. Each family sees their own player, team and the date.")}</p>
		</div>
	</div>

	<div class="row" style="gap:8px">
		<button class="primary" onclick={save} disabled={busy}>{form ? tr("Save changes") : tr("Create and send to families")}</button>
		<button class="ghost" onclick={() => history.back()}>{tr("Cancel")}</button>
	</div>
	{#if !form}<p class="small muted">{tr("Families get a notification to sign it. You can change the text until the first family signs.")}</p>{/if}
</div>

<style>
	.cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; align-items: start; }
	@media (max-width: 860px) { .cols { grid-template-columns: minmax(0, 1fr); } }
	textarea { font-family: var(--mono, ui-monospace, monospace); font-size: .9rem; line-height: 1.55; resize: vertical; }
	.tools { gap: 6px; align-items: center; }
	.tools .chip { font-size: .8rem; padding: 2px 8px; }
	.frow { display: grid; gap: 6px; padding: 10px 12px; border-bottom: 1px solid var(--border); }
	.frow:last-child { border-bottom: none; }
	.frow input.grow { flex: 1; min-width: 0; }
	.opts { gap: 12px; align-items: center; }
	.opts select { width: auto; }
	.opts input[type='checkbox'] { width: auto; }
	.paper { background: var(--surface); }
	.q { padding: 6px 0; }
	.ans { border-bottom: 1px dashed var(--faint); color: var(--faint); padding: 2px 0; font-size: .9rem; }
	.box { display: inline-block; width: 12px; height: 12px; border: 1.5px solid var(--muted); border-radius: 2px; vertical-align: -1px; }
	.sig { margin-top: 10px; }
	.sigline { font-weight: 700; font-size: 1.3rem; border-bottom: 1.5px solid var(--text); max-width: 280px; padding-bottom: 2px; }
</style>
