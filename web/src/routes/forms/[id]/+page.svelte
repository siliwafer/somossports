<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import { onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { shareOrCopy } from '#lib/client/share.ts';
	import { answerText, placedIds, questions } from '#lib/formdoc.ts';
	import FormDoc from '#lib/components/FormDoc.svelte';
	import type { Form, FormField, FormStatus, FormTodo } from '#lib/types.ts';

	let form = $state<Form | null>(null);
	let status = $state<FormStatus | null>(null);
	let todos = $state<FormTodo[]>([]);
	let player = $state(page.url.searchParams.get('player') ?? '');
	let answers = $state<Record<string, string>>({});
	let signed = $state('');
	let consent = $state(false);
	let error = $state('');
	let justSigned = $state<{ responseId: string; name: string } | null>(null);

	async function load() {
		form = await api.get<Form>(`/forms/${page.params.id}`);
		if (form.canManage) status = await api.get<FormStatus>(`/forms/${form.id}/responses`);
		todos = (await api.get<FormTodo[]>('/forms/todo')).filter((t) => t.form.id === form!.id);
		if (!todos.some((t) => t.playerId === player)) player = todos[0]?.playerId ?? '';
	}
	onMount(() => load().catch((e) => (error = errorText(e))));

	const todo = $derived(todos.find((t) => t.playerId === player));
	const localDay = () => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	};
	const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(dateLocale(), { dateStyle: 'long' });

	// Fields in the order families meet them: in the text first, then the questions after it.
	const ordered = $derived.by(() => {
		if (!form) return [] as FormField[];
		const ids = placedIds(form.body, form.fields);
		return [...ids.map((id) => form!.fields.find((f) => f.id === id)).filter((f): f is FormField => !!f), ...questions(form.body, form.fields)];
	});
	const values = $derived.by(() => {
		const v: Record<string, string> = {};
		if (todo?.auto) {
			v.player = todo.auto.player;
			if (todo.auto.birthdate) v.birthdate = fmtDay(todo.auto.birthdate);
			v.team = todo.auto.team;
		}
		if (signed.trim()) v.signer = signed.trim();
		v.date = fmtDay(localDay());
		for (const f of form?.fields ?? []) {
			const a = answers[f.id];
			if (a) v[f.id] = f.type === 'date' ? fmtDay(a) : answerText(f, a, tr);
		}
		return v;
	});

	async function pick(id: string) {
		await tick();
		const el = document.getElementById(id === 'signer' ? 'sign-name' : `f-${id}`);
		el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
		el?.focus({ preventScroll: true });
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			const r = await api.post<Form & { responseId: string }>(`/forms/${form!.id}/responses`, { playerId: player, answers, signedName: signed, consent, today: localDay() });
			justSigned = { responseId: r.responseId, name: todo?.playerName ?? '' };
			answers = {};
			consent = false;
			await load();
			window.scrollTo({ top: 0, behavior: 'smooth' });
		} catch (err) {
			error = errorText(err);
		}
	}

	// Staff: nudge everyone who hasn't signed, or share the link anywhere.
	let alsoChat = $state(true);
	let reminded = $state('');
	let copied = $state(false);
	const link = $derived(form ? `${page.url.origin}/forms/${form.id}` : '');
	async function remind() {
		error = '';
		try {
			const r = await api.post<{ players: number; people: number; posted: boolean }>(`/forms/${form!.id}/remind`, { chat: alsoChat && !!form!.teamId });
			reminded = r.players ? (r.posted ? tr("Reminded {0} families and posted in the parents chat.", [r.people]) : tr("Reminded {0} families.", [r.people])) : tr("Everyone has signed.");
		} catch (err) {
			error = errorText(err);
		}
	}
	async function copyLink() {
		copied = (await shareOrCopy({ title: form!.title, url: link })) === 'copied';
	}
	async function remove() {
		if (!confirm(tr("Delete this form? Signed copies are kept as records."))) return;
		await api.del(`/forms/${form!.id}`);
		goto('/me');
	}
	const pdf = (responseId: string) => `/api/v1/form-responses/${responseId}/pdf`;
	const when = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });
</script>

<svelte:head><title>{tr("{0} · Somos Sports", [form?.title ?? tr("Form")])}</title></svelte:head>

<div class="stack" style="gap:16px; max-width:760px">
	<a href="/today" class="back">{tr("← Today")}</a>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if form}
		<div class="page-head row between wrap">
			<div><span class="small muted">{form.from}</span><h1>{form.title}</h1></div>
			{#if form.editable}<a class="btn small" href="/forms/{form.id}/edit">{tr("Edit")}</a>{/if}
		</div>

		{#if justSigned}
			<div class="ok-box row between wrap" style="gap:10px">
				<span>{todos.length ? tr("Signed for {0}. One more to go below.", [justSigned.name]) : tr("Signed for {0}. Thank you.", [justSigned.name])}</span>
				<a class="btn small" href={pdf(justSigned.responseId)} target="_blank" rel="noopener">{tr("Your signed copy (PDF)")}</a>
			</div>
		{/if}

		{#if todo}
			<form class="card pad stack" onsubmit={submit}>
				{#if todos.length > 1}
					<label class="field">{tr("For")} <select bind:value={player}>{#each todos as t (t.playerId)}<option value={t.playerId}>{t.playerName}</option>{/each}</select></label>
				{/if}
				<div class="paper"><FormDoc body={form.body} fields={form.fields} {values} onpick={pick} /></div>

				{#if ordered.length}
					<h3 class="fill-head">{tr("Fill in")}</h3>
					{#each ordered as f (f.id)}
						{#if f.type === 'checkbox'}
							<label class="row check"><input id="f-{f.id}" type="checkbox" checked={answers[f.id] === 'yes'} onchange={(e) => (answers[f.id] = e.currentTarget.checked ? 'yes' : '')} required={f.required} /> <span>{f.label}{f.required ? ' *' : ''}</span></label>
						{:else}
							<label class="field">{f.label}{f.required ? ' *' : ''}
								{#if f.type === 'longtext'}<textarea id="f-{f.id}" rows="3" bind:value={answers[f.id]} required={f.required}></textarea>
								{:else if f.type === 'yesno'}<select id="f-{f.id}" bind:value={answers[f.id]} required={f.required}><option value="">{tr("Choose")}</option><option value="yes">{tr("Yes")}</option><option value="no">{tr("No")}</option></select>
								{:else if f.type === 'date'}<input id="f-{f.id}" type="date" bind:value={answers[f.id]} required={f.required} />
								{:else}<input id="f-{f.id}" bind:value={answers[f.id]} required={f.required} />{/if}
							</label>
						{/if}
					{/each}
				{/if}

				<h3 class="fill-head">{tr("Sign")}</h3>
				<label class="field">{tr("Type your full name to sign")} <input id="sign-name" bind:value={signed} required autocomplete="name" /></label>
				<label class="row check"><input type="checkbox" bind:checked={consent} required /> <span>{tr("I agree to sign electronically. My typed name is my signature, the same as signing on paper, and I agree to get my copy of this record electronically.")}</span></label>
				<p class="small muted">{tr("Signing for {0}. We keep a sealed record of what you signed, with the date, time and your device, and you'll get a copy.", [todo.playerName])}</p>
				<button class="primary">{tr("Sign and submit")}</button>
			</form>
		{/if}

		{#if form.signed?.length}
			<section class="card pad stack">
				<h3 style="margin:0">{tr("Your signed copies")}</h3>
				{#each form.signed as s (s.responseId)}
					<div class="row between wrap" style="gap:8px">
						<span>{s.playerName} <span class="small muted">· {when(s.signedAt)}</span></span>
						<a class="small" href={pdf(s.responseId)} target="_blank" rel="noopener">{tr("PDF")}</a>
					</div>
				{/each}
			</section>
		{/if}

		{#if status}
			<section class="stack">
				<div class="row between wrap">
					<h2>{tr("Responses")} <span class="faint">{form.done}/{form.total}</span></h2>
					<button class="small danger" onclick={remove}>{tr("Delete form")}</button>
				</div>
				<div class="card pad stack">
					<p class="small muted">{tr("Remind sends a notification to every family that hasn't signed. Tapping it opens this form for their player.")}</p>
					<div class="row wrap" style="gap:10px; align-items:center">
						<button class="primary small" onclick={remind} disabled={form.done >= form.total}>{tr("Remind who hasn't signed")}</button>
						{#if form.teamId}<label class="row small" style="gap:6px"><input type="checkbox" bind:checked={alsoChat} style="width:auto" /> {tr("Also post in the parents chat")}</label>{/if}
						<button class="small" onclick={copyLink}>{copied ? tr("Link copied") : tr("Share link")}</button>
					</div>
					{#if reminded}<p class="small ok-text">{reminded}</p>{/if}
				</div>
				<div class="card">
					{#each status.players as p (p.playerId)}
						<details class="resp">
							<summary class="row">
								<span class="grow bold">{p.name}</span>
								{#if p.response}<span class="badge brand">{tr("Signed by {0}", [p.response.signedName])}</span>{:else}<span class="badge accent">{tr("Missing")}</span>{/if}
							</summary>
							{#if p.response}
								<dl>
									{#each form.fields as f (f.id)}{#if p.response.answers[f.id]}<dt>{f.label}</dt><dd>{answerText(f, p.response.answers[f.id], tr)}</dd>{/if}{/each}
									<dt>{tr("Signed")}</dt><dd>{when(p.response.signedAt)}{p.response.signedBy ? ` · ${p.response.signedBy}` : ''}</dd>
									<dt>{tr("Record")}</dt><dd>{p.response.sealed ? (p.response.timestampedAt ? tr("Sealed and timestamped") : tr("Sealed; timestamp pending")) : tr("Signed before sealed records")}</dd>
								</dl>
								<a class="small" href={pdf(p.response.id)} target="_blank" rel="noopener">{tr("Signed copy (PDF)")}</a>
							{/if}
						</details>
					{/each}
				</div>
			</section>
		{/if}
	{/if}
</div>

<style>
	.paper { background: var(--surface-2); padding: 16px 18px; border-radius: var(--radius-sm); }
	.fill-head { margin: 8px 0 0; font-size: 1rem; }
	.check { gap: 10px; align-items: flex-start; }
	.check input { width: auto; margin-top: 4px; }
	.resp { border-bottom: 1px solid var(--border); padding: 10px 16px; }
	.resp:last-child { border-bottom: none; }
	.resp summary { cursor: pointer; list-style: none; }
	dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; margin: 8px 0; font-size: .92rem; }
	dt { color: var(--muted); }
	dd { margin: 0; white-space: pre-wrap; }
	.ok-box { background: color-mix(in srgb, var(--ok) 12%, var(--surface)); border-left: 4px solid var(--ok); padding: 10px 14px; border-radius: var(--radius-sm); }
</style>
