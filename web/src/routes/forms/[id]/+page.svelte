<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import type { Form, FormStatus, FormTodo } from '#lib/types.ts';

	let form = $state<Form | null>(null);
	let status = $state<FormStatus | null>(null);
	let todos = $state<FormTodo[]>([]);
	let player = $state(page.url.searchParams.get('player') ?? '');
	let answers = $state<Record<string, string>>({});
	let signed = $state('');
	let error = $state('');
	let done = $state(false);

	onMount(async () => {
		try {
			form = await api.get<Form>(`/forms/${page.params.id}`);
			if (form.canManage) status = await api.get<FormStatus>(`/forms/${form.id}/responses`);
			todos = (await api.get<FormTodo[]>('/forms/todo')).filter((t) => t.form.id === form!.id);
			if (!player && todos.length) player = todos[0].playerId;
		} catch (e) {
			error = errorText(e);
		}
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			await api.post(`/forms/${form!.id}/responses`, { playerId: player, answers, signedName: signed });
			todos = todos.filter((t) => t.playerId !== player);
			done = true;
			answers = {};
			if (todos.length) player = todos[0].playerId;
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
		try {
			if (navigator.share) await navigator.share({ title: form!.title, url: link });
			else await navigator.clipboard.writeText(link);
			copied = true;
		} catch {
			/* closed the share sheet */
		}
	}

	async function remove() {
		if (!confirm(tr("Delete this form and everyone’s answers?"))) return;
		await api.del(`/forms/${form!.id}`);
		goto('/me');
	}
	const who = $derived(todos.find((t) => t.playerId === player)?.playerName ?? status?.players.find((p) => p.playerId === player)?.name ?? '');
</script>

<svelte:head><title>{tr("{0} · TeamLedger", [form?.title ?? tr("Form")])}</title></svelte:head>

<div class="stack" style="gap:16px; max-width:720px">
	<a href="/today" class="back">{tr("← Today")}</a>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if form}
		<div class="page-head"><div><span class="small muted">{form.from}</span><h1>{form.title}</h1></div></div>

		{#if todos.length || player}
			<form class="card pad stack" onsubmit={submit}>
				{#if done}<div class="ok-box">{(todos.length ? tr("Signed. Thank you. One more to go below.") : tr("Signed. Thank you."))}</div>{/if}
				{#if todos.length}
					{#if todos.length > 1}
						<label class="field">{tr("For")} <select bind:value={player}>{#each todos as t (t.playerId)}<option value={t.playerId}>{t.playerName}</option>{/each}</select></label>
					{:else}
						<p class="bold">{tr("For {0}", [who])}</p>
					{/if}
					{#if form.body}<div class="body">{form.body}</div>{/if}
					{#each form.fields as f (f.id)}
						<label class="field">{tr(f.label)}{f.required ? ' *' : ''}
							{#if f.type === 'longtext'}<textarea rows="3" bind:value={answers[f.id]} required={f.required}></textarea>
							{:else if f.type === 'yesno'}<select bind:value={answers[f.id]} required={f.required}><option value="">{tr("Choose")}</option><option value="yes">{tr("Yes")}</option><option value="no">{tr("No")}</option></select>
							{:else if f.type === 'date'}<input type="date" bind:value={answers[f.id]} required={f.required} />
							{:else}<input bind:value={answers[f.id]} required={f.required} />{/if}
						</label>
					{/each}
					<label class="field">{tr("Type your full name to sign")} <input bind:value={signed} required autocomplete="name" /></label>
					<p class="small muted">{tr("Signing for {0}. Your name, the date and time are recorded.", [who])}</p>
					<button class="primary">{tr("Sign and submit")}</button>
				{:else if done}
					<a class="btn" href="/today">{tr("Back to Today")}</a>
				{/if}
			</form>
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
									{#each form.fields as f (f.id)}{#if p.response.answers[f.id]}<dt>{tr(f.label)}</dt><dd>{p.response.answers[f.id]}</dd>{/if}{/each}
									<dt>{tr("Signed")}</dt><dd>{new Date(p.response.signedAt).toLocaleString()}{p.response.signedBy ? ` by ${p.response.signedBy}` : ''}</dd>
								</dl>
							{/if}
						</details>
					{/each}
				</div>
			</section>
		{/if}
	{/if}
</div>

<style>
	.body { white-space: pre-wrap; background: var(--surface-2); padding: 12px 14px; border-radius: var(--radius-sm); font-size: .95rem; }
	.resp { border-bottom: 1px solid var(--border); padding: 10px 16px; }
	.resp:last-child { border-bottom: none; }
	.resp summary { cursor: pointer; list-style: none; }
	dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; margin: 8px 0 0; font-size: .92rem; }
	dt { color: var(--muted); }
	dd { margin: 0; white-space: pre-wrap; }
	.ok-box { background: color-mix(in srgb, var(--ok) 12%, var(--surface)); border-left: 4px solid var(--ok); padding: 10px 14px; border-radius: var(--radius-sm); }
</style>
