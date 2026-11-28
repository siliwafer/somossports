<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { money, toCents } from '#lib/money.ts';
	import type { Charge, Form, TeamStats } from '#lib/types.ts';

	/** On a team page: dues and shared costs, forms, and season stats. */
	let { teamId, staff }: { teamId: string; staff: boolean } = $props();

	let charges = $state<Charge[]>([]);
	let forms = $state<Form[]>([]);
	let stats = $state<TeamStats | null>(null);
	let error = $state('');
	let open = $state<string | null>(null);
	let asking = $state(false);
	let ask = $state({ kind: 'dues' as 'dues' | 'expense', title: '', amount: '', dueAt: '', note: '' });

	async function load() {
		try {
			[charges, forms, stats] = await Promise.all([
				api.get<Charge[]>(`/teams/${teamId}/charges`),
				api.get<Form[]>(`/teams/${teamId}/forms`),
				api.get<TeamStats>(`/teams/${teamId}/stats`)
			]);
		} catch (e) {
			error = errorText(e);
		}
	}

	async function createCharge(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const amountCents = toCents(ask.amount);
		if (!amountCents) return (error = tr("Enter an amount, like 85 or 12.50"));
		try {
			await api.post(`/teams/${teamId}/charges`, { kind: ask.kind, title: ask.title, amountCents, dueAt: ask.dueAt ? new Date(`${ask.dueAt}T23:59`).toISOString() : null, note: ask.note || null });
			asking = false;
			ask = { kind: 'dues', title: '', amount: '', dueAt: '', note: '' };
			await load();
		} catch (err) {
			error = errorText(err);
		}
	}
	async function mark(lineId: string, status: 'paid' | 'waived' | 'due') {
		try {
			const c = await api.patch<Charge>(`/payments/${lineId}`, { status });
			charges = charges.map((x) => (x.id === c.id ? c : x));
		} catch (e) {
			error = errorText(e);
		}
	}
	async function refund(lineId: string, amount: number) {
		if (!confirm(tr('Refund {0} to their card?', [money(amount)]))) return;
		error = '';
		try {
			const c = await api.post<Charge>(`/payments/${lineId}/refund`, {});
			charges = charges.map((x) => (x.id === c.id ? c : x));
		} catch (err) {
			error = errorText(err);
		}
	}
	async function removeCharge(c: Charge) {
		if (!confirm(tr("Delete “{0}”?", [c.title]))) return;
		try {
			await api.del(`/charges/${c.id}`);
			await load();
		} catch (e) {
			error = errorText(e);
		}
	}
	async function addForm(kind: 'waiver' | 'medical' | 'custom') {
		try {
			let body: Record<string, unknown> = { kind };
			if (kind === 'custom') {
				const title = prompt(tr("Form title"));
				if (!title) return;
				const questions = prompt(tr("Questions, separated by semicolons (e.g. Jersey size; T-shirt size)")) ?? '';
				body = { kind, title, fields: questions.split(';').map((q) => q.trim()).filter(Boolean).map((label) => ({ label, type: 'text', required: true })) };
			}
			await api.post(`/teams/${teamId}/forms`, body);
			await load();
		} catch (e) {
			error = errorText(e);
		}
	}
	onMount(load);

	const statCols = $derived((stats?.kinds ?? []).filter((k) => stats!.players.some((p) => p.totals[k.id])));
</script>

{#if error}<div class="error-box">{error}</div>{/if}

<section class="stack">
	<div class="row between wrap">
		<h2><Icon name="money" size={20} /> {tr("Dues and costs")}</h2>
		{#if staff}<button class="small" onclick={() => (asking = !asking)}><Icon name="plus" size={16} /> {tr("Request payment")}</button>{/if}
	</div>
	{#if asking}
		<form class="card pad stack" onsubmit={createCharge}>
			<div class="row wrap">
				<label class="row small"><input type="radio" bind:group={ask.kind} value="dues" style="width:auto" /> {tr("Dues (same amount for each player)")}</label>
				<label class="row small"><input type="radio" bind:group={ask.kind} value="expense" style="width:auto" /> {tr("Split a cost between families")}</label>
			</div>
			<div class="grid-2">
				<label class="field">{tr("What for")} <input bind:value={ask.title} required placeholder={ask.kind === 'dues' ? tr("Spring dues") : tr("Tournament hotel")} /></label>
				<label class="field">{ask.kind === 'dues' ? tr("Per player") : tr("Total to split")} <input bind:value={ask.amount} required inputmode="decimal" placeholder="85" /></label>
				<label class="field">{tr("Due")} <input type="date" bind:value={ask.dueAt} /></label>
				<label class="field">{tr("Note")} <input bind:value={ask.note} placeholder={tr("What it covers")} /></label>
			</div>
			<div class="row"><button class="primary">{tr("Send to families")}</button><button type="button" class="ghost" onclick={() => (asking = false)}>{tr("Cancel")}</button></div>
		</form>
	{/if}
	{#each charges as c (c.id)}
		<div class="card">
			<button class="head row" onclick={() => (open = open === c.id ? null : c.id)}>
				<span class="grow"><span class="bold">{c.title}</span> <span class="small muted">· {c.kind === 'dues' ? `${money(c.amountCents)} a player` : `${money(c.amountCents)} split`}{c.dueAt ? ` · due ${new Date(c.dueAt).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })}` : ''}</span></span>
				{#if c.canManage}<span class="small">{tr("{0}/{1} paid · {2}", [c.totals.paidLines, c.totals.lines, money(c.totals.paidCents)])}</span>{/if}
				<span class="faint">{open === c.id ? '▾' : '▸'}</span>
			</button>
			{#if open === c.id}
				{#if c.note}<p class="small muted pad" style="padding-top:0">{c.note}</p>{/if}
				{#each c.lines as l (l.id)}
					<div class="line row wrap">
						<span class="grow">{l.payer}{l.playerName ? ` · ${l.playerName}` : ''}</span>
						<span class="bold">{money(l.amountCents)}</span>
						<span class="badge {l.status === 'paid' ? 'brand' : l.status === 'due' ? 'accent' : ''}">{l.status === 'paid' ? (l.method === 'cash' ? tr("Paid (cash)") : tr("Paid")) : l.status === 'due' ? tr("Due") : l.status === 'refunded' ? tr("Refunded") : tr("Waived")}</span>
						{#if l.canPay}<a class="btn small primary" href="/payments">{tr("Pay")}</a>{/if}
						{#if c.canManage}
							{#if l.status === 'due'}
								<button class="small ghost" onclick={() => mark(l.id, 'paid')}>{tr("Mark paid")}</button>
								<button class="small ghost" onclick={() => mark(l.id, 'waived')}>{tr("Waive")}</button>
							{:else if l.status === 'paid' && (l.method === 'card' || l.method === 'test')}
								<button class="small ghost" onclick={() => refund(l.id, l.amountCents)}>{tr("Refund")}</button>
							{:else if l.status !== 'refunded'}
								<button class="small ghost" onclick={() => mark(l.id, 'due')}>{tr("Undo")}</button>
							{/if}
						{/if}
					</div>
				{/each}
				{#if c.canManage}<div class="pad"><button class="small danger" onclick={() => removeCharge(c)}>{tr("Delete")}</button></div>{/if}
			{/if}
		</div>
	{:else}
		<p class="small muted">{staff ? tr("Ask families for dues, or split a cost like a tournament fee. They pay by card from the app; you can mark cash and checks.") : tr("Nothing owed to this team.")}</p>
	{/each}
</section>

<section class="stack">
	<div class="row between wrap">
		<h2><Icon name="note" size={20} /> {tr("Forms")}</h2>
		{#if staff}
			<div class="row wrap">
				<button class="small" onclick={() => addForm('waiver')}>{tr("+ Waiver")}</button>
				<button class="small" onclick={() => addForm('medical')}>{tr("+ Medical form")}</button>
				<button class="small" onclick={() => addForm('custom')}>{tr("+ Custom")}</button>
			</div>
		{/if}
	</div>
	{#if forms.length}
		<div class="card">
			{#each forms as f (f.id)}
				<a class="line row" href="/forms/{f.id}">
					<span class="grow"><span class="bold">{f.title}</span> <span class="small muted">· {f.from}</span></span>
					<span class="small {f.done < f.total ? 'warn' : 'muted'}">{tr("{0}/{1} done", [f.done, f.total])}</span>
					<span class="faint">›</span>
				</a>
			{/each}
		</div>
	{:else}
		<p class="small muted">{staff ? tr("Add a waiver or medical form; families sign it from Today.") : tr("No forms for this team.")}</p>
	{/if}
</section>

{#if stats && (stats.record.w + stats.record.l + stats.record.t > 0 || stats.players.some((p) => p.points || Object.keys(p.totals).length))}
	<section class="stack">
		<h2><Icon name="trophy" size={20} /> {tr("Season")} <span class="faint">{stats.record.w}–{stats.record.l}{stats.record.t ? `–${stats.record.t}` : ''}</span></h2>
		<div class="card tablewrap">
			<table>
				<thead><tr><th>{tr("Player")}</th><th>{tr("GP")}</th><th>{tr("Pts")}</th>{#each statCols as k (k.id)}<th title={tr(k.label)}>{tr(k.label)}</th>{/each}</tr></thead>
				<tbody>
					{#each stats.players as p (p.playerId)}
						<tr><td>{p.jersey ? `#${p.jersey} ` : ''}{p.name}</td><td>{p.games}</td><td class="bold">{p.points}</td>{#each statCols as k (k.id)}<td>{p.totals[k.id] ?? ''}</td>{/each}</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

<style>
	.head { width: 100%; padding: 12px 16px; background: none; border: none; text-align: left; color: var(--text); font: inherit; gap: 10px; }
	.line { padding: 10px 16px; border-top: 1px solid var(--border); gap: 10px; color: var(--text); }
	a.line:hover { text-decoration: none; background: var(--surface-2); }
	.warn { color: var(--accent); font-weight: 600; }
	.tablewrap { overflow-x: auto; }
	table { border-collapse: collapse; width: 100%; }
	th, td { padding: 8px 10px; border-bottom: 1px solid var(--border); text-align: center; font-variant-numeric: tabular-nums; white-space: nowrap; }
	th:first-child, td:first-child { text-align: left; }
	thead th { font-family: var(--display); text-transform: uppercase; font-size: .75rem; letter-spacing: .05em; background: var(--surface-2); }
</style>
