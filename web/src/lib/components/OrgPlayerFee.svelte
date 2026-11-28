<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { api, errorText } from '#lib/client/api.ts';
	import { money } from '#lib/money.ts';
	import { dateLocale } from '#lib/i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import type { Charge, OrgPlayerFee } from '#lib/types.ts';

	/** An organization's per-player registration: set by admins, shown to everyone whose teams play there. */
	let { orgId, fee: initial, admin }: { orgId: string; fee: OrgPlayerFee; admin: boolean } = $props();
	let fee = $state<OrgPlayerFee>(untrack(() => initial));
	$effect(() => {
		fee = initial;
	});
	let editing = $state(false);
	let amount = $state('');
	let until = $state('');
	let error = $state('');
	let showAll = $state(false);

	const fullDate = (iso: string) => new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
	const active = $derived(fee.feeCents != null && !!fee.until && Date.parse(fee.until) > Date.now());
	const lines = $derived(fee.charge ? [...fee.charge.lines].sort((a, b) => (a.status === 'due' ? 0 : 1) - (b.status === 'due' ? 0 : 1)) : []);
	const due = $derived(lines.filter((l) => l.status === 'due'));

	function edit() {
		amount = fee.feeCents ? String(fee.feeCents / 100) : '';
		until = fee.until ? fee.until.slice(0, 10) : '';
		editing = true;
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			const n = Number(amount.replace(/[$,]/g, ''));
			fee = await api.put<OrgPlayerFee>(`/orgs/${orgId}/player-fee`, amount.trim() ? { feeCents: Math.round(n * 100), until } : { feeCents: null });
			editing = false;
		} catch (err) {
			error = errorText(err);
		}
	}
	async function mark(lineId: string, status: 'paid' | 'waived' | 'due') {
		error = '';
		try {
			const c = await api.patch<Charge>(`/payments/${lineId}`, { status });
			fee = { ...fee, charge: c };
		} catch (err) {
			error = errorText(err);
		}
	}
	async function refund(lineId: string, amount: number) {
		if (!confirm(tr('Refund {0} to their card?', [money(amount)]))) return;
		error = '';
		try {
			const c = await api.post<Charge>(`/payments/${lineId}/refund`, {});
			fee = { ...fee, charge: c };
		} catch (err) {
			error = errorText(err);
		}
	}
</script>

{#if admin || active}
	<section class="card pad stack">
		<div class="row between wrap">
			<span class="grow">
				<span class="bold">{tr("Player registration")}</span><br />
				<span class="small muted">
					{#if active}
						{tr("{0} a player, good through {1}. One payment covers a player on every team in your leagues.", [money(fee.feeCents!), fullDate(fee.until!)])}
					{:else}
						{tr("Ask each player for one registration fee that covers them on any team in your leagues until a date you choose.")}
					{/if}
				</span>
			</span>
			{#if admin && !editing}<button class="small" onclick={edit}>{active ? tr("Change") : tr("Set a fee")}</button>{/if}
		</div>
		{#if error}<div class="error-box">{error}</div>{/if}
		{#if editing}
			<form class="stack" onsubmit={save}>
				<div class="grid-2">
					<label class="field">{tr("Fee per player ($)")} <input bind:value={amount} inputmode="decimal" placeholder={tr("None")} /></label>
					<label class="field">{tr("Good through")} <input type="date" bind:value={until} required={!!amount.trim()} /></label>
				</div>
				<p class="small muted">{tr("Players already registered stay covered until their date. When it passes, anyone still playing is asked again.")}</p>
				<div class="row"><button class="primary small">{tr("Save")}</button><button type="button" class="small ghost" onclick={() => (editing = false)}>{tr("Cancel")}</button></div>
			</form>
		{/if}
		{#if admin && fee.charge}
			<div class="row small" style="gap:14px">
				<span class="bold">{tr("{0} of {1} registered", [fee.charge.totals.paidLines, fee.charge.totals.lines])}</span>
				<span>{tr("{0} collected", [money(fee.charge.totals.paidCents)])}</span>
				{#if due.length}<span class="badge accent">{tr("{0} due", [money(fee.charge.totals.dueCents)])}</span>{/if}
			</div>
			{#each showAll ? lines : due.slice(0, 8) as l (l.id)}
				<div class="row wrap line">
					<span class="grow"><span class="bold">{l.playerName ?? ''}</span> <span class="small muted">{l.payer}</span></span>
					{#if l.status === 'due'}
						<button class="small ghost" onclick={() => mark(l.id, 'paid')}>{tr("Paid in cash")}</button>
						<button class="small ghost" onclick={() => mark(l.id, 'waived')}>{tr("Waive")}</button>
					{:else}
						<span class="small {l.status === 'paid' ? 'ok' : 'muted'}">{l.status === 'paid' ? tr("Paid") : l.status === 'refunded' ? tr("Refunded") : tr("Waived")}</span>
						{#if l.status === 'paid' && (l.method === 'card' || l.method === 'test')}<button class="small ghost" onclick={() => refund(l.id, l.amountCents)}>{tr("Refund")}</button>
						{:else if l.status !== 'refunded'}<button class="small ghost" onclick={() => mark(l.id, 'due')}>{tr("Undo")}</button>{/if}
					{/if}
				</div>
			{/each}
			{#if lines.length > due.slice(0, 8).length || showAll}
				<button class="small ghost" style="align-self:flex-start" onclick={() => (showAll = !showAll)}>{showAll ? tr("Show only who owes") : tr("Show all {0} players", [lines.length])}</button>
			{/if}
		{/if}
	</section>
{/if}

<style>
	.line { gap: 8px; border-top: 1px solid var(--border); padding-top: 8px; }
	.ok { color: var(--ok); font-weight: 650; }
</style>
