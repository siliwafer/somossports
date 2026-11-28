<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { api, errorText } from '#lib/client/api.ts';
	import { money } from '#lib/money.ts';
	import type { MyPayments, PaymentLine } from '#lib/types.ts';

	let p = $state<MyPayments | null>(null);
	let error = $state('');
	let notice = $state('');
	let busy = $state<string | null>(null);

	async function load() {
		try {
			p = await api.get<MyPayments>('/payments');
		} catch (e) {
			error = errorText(e);
		}
	}

	async function pay(l: PaymentLine) {
		error = '';
		busy = l.id;
		try {
			const { url } = await api.post<{ url: string }>(`/payments/${l.id}/checkout`);
			location.href = url;
		} catch (e) {
			error = errorText(e);
			busy = null;
		}
	}

	onMount(async () => {
		const session = page.url.searchParams.get('session');
		if (session) {
			const r = await api.post<{ status: string | null }>('/payments/confirm', { sessionId: session }).catch(() => null);
			notice = r?.status === 'paid' ? tr("Payment received. Thank you!") : tr("We’re confirming your payment with the bank. It’ll show as paid shortly.");
		} else if (page.url.searchParams.get('paid')) notice = tr("Paid. Thank you!");
		else if (page.url.searchParams.get('cancelled')) notice = tr("Payment cancelled. Nothing was charged.");
		await load();
	});

	const total = $derived((p?.due ?? []).filter((l) => l.canPay).reduce((n, l) => n + l.amountCents, 0));
	const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }) : '');
</script>

<svelte:head><title>{tr("Payments · Somos Sports")}</title></svelte:head>

<div class="stack" style="gap:18px; max-width:760px">
	<a href="/me" class="back">{tr("← Me")}</a>
	<div class="page-head"><h1>{tr("Payments")}</h1></div>
	{#if notice}<div class="ok-box">{notice}</div>{/if}
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if p?.provider === 'test'}<p class="small muted">{tr("Development server: paying marks it paid without charging a card.")}</p>{/if}
	{#if p && !p.provider}<p class="small muted">{tr("Card payments aren’t set up on this server yet. Your coach or league can mark cash or checks as paid.")}</p>{/if}

	{#if p}
		<section class="stack">
			<h2>{tr("Due")} {#if total}<span class="faint">{money(total)}</span>{/if}</h2>
			<div class="card">
				{#each p.due as l (l.id)}
					<div class="line row wrap">
						<span class="grow">
							<span class="bold">{l.title}</span>{l.playerName ? ` · ${l.playerName}` : ''}<br />
							<span class="small muted">{l.from}{l.teamId ? ` · ${l.payer}` : ''}{l.dueAt ? ` · due ${date(l.dueAt)}` : ''}</span>
						</span>
						<span class="amt">{money(l.amountCents)}</span>
						{#if l.canPay && p.provider}<button class="primary small" disabled={busy === l.id} onclick={() => pay(l)}>{busy === l.id ? tr("Opening…") : tr("Pay")}</button>{/if}
					</div>
				{:else}
					<p class="empty">{tr("Nothing due. You’re all paid up.")}</p>
				{/each}
			</div>
		</section>
		{#if p.paid.length}
			<section class="stack">
				<h2>{tr("History")}</h2>
				<div class="card">
					{#each p.paid as l (l.id)}
						<div class="line row wrap">
							<span class="grow"><span class="bold">{l.title}</span>{l.playerName ? ` · ${l.playerName}` : ''}<br /><span class="small muted">{l.from} · {l.status === 'waived' ? 'waived' : `paid ${l.method === 'cash' ? tr("in cash or check ") : ''}${date(l.paidAt)}`}</span></span>
							<span class="amt" class:faint={l.status === 'waived'}>{money(l.amountCents)}</span>
						</div>
					{/each}
				</div>
			</section>
		{/if}
	{/if}
</div>

<style>
	.line { padding: 12px 16px; border-bottom: 1px solid var(--border); gap: 12px; }
	.line:last-child { border-bottom: none; }
	.amt { font-family: var(--display); font-weight: 700; font-size: 1.2rem; font-variant-numeric: tabular-nums; }
	.ok-box { background: color-mix(in srgb, var(--ok) 12%, var(--surface)); border-left: 4px solid var(--ok); padding: 10px 14px; border-radius: var(--radius-sm); }
</style>
