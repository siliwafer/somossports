<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import { api, errorText } from '#lib/client/api.ts';
	import { money } from '#lib/money.ts';
	import { page } from '$app/state';
	import type { PayeeKind, PayoutAccount, PayoutStatus } from '#lib/types.ts';

	/**
	 * Where an organization, club or team gets paid: connect a bank account through Stripe, then
	 * see what's been sent and what's waiting. Shown only to people who can see it (the API says).
	 */
	let { kind, id }: { kind: PayeeKind; id: string } = $props();
	let acct = $state<PayoutAccount | null>(null);
	let error = $state('');
	let busy = $state(false);
	let showAll = $state(false);

	async function load() {
		try {
			acct = await api.get<PayoutAccount>(`/payouts/${kind}/${id}`);
		} catch {
			acct = null;
		}
	}
	$effect(() => {
		void kind;
		void id;
		load();
	});

	async function open(path: 'onboard' | 'dashboard') {
		error = '';
		busy = true;
		try {
			const { url } = await api.post<{ url: string }>(`/payouts/${kind}/${id}/${path}`);
			if (url.startsWith('http') && new URL(url).origin !== location.origin) location.href = url;
			else await load();
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}

	const day = (iso: string) => new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
	const label = (s: PayoutStatus) =>
		({ none: tr("Not set up"), onboarding: tr("Not finished"), pending: tr("Stripe is checking"), action: tr("Needs your attention"), ready: tr("Payouts on") })[s];
	const BADGE: Record<PayoutStatus, string> = { none: 'warn', onboarding: 'warn', pending: '', action: 'warn', ready: 'ok' };
	const usesClub = $derived(acct?.status === 'none' && acct.viaClub?.status === 'ready');
	const shown = $derived(acct ? (showAll ? acct.recent : acct.recent.slice(0, 5)) : []);
	const returned = $derived(page.url.searchParams.has('payouts'));
</script>

{#if acct}
	<section class="card pad stack" id="payouts">
		<div class="row between wrap">
			<span class="grow">
				<span class="bold">{tr("Payouts")}</span>
				<span class="badge {usesClub ? 'ok' : BADGE[acct.status]}">{usesClub ? tr("Paid through {0}", [acct.viaClub!.name]) : label(acct.status)}</span><br />
				<span class="small muted">
					{#if acct.status === 'ready'}
						{tr("Card payments go to your bank account. Stripe pays out weekly.")}
					{:else if usesClub}
						{tr("Card payments go to {0}’s bank account. Set up your own to be paid directly.", [acct.viaClub!.name])}
					{:else if acct.status === 'pending'}
						{tr("Stripe is verifying your details. This usually takes a few minutes, sometimes a day or two.")}
					{:else if acct.status === 'action'}
						{tr("Stripe needs a little more information before it can send money.")}
					{:else if acct.status === 'onboarding'}
						{tr("Finish setting up with Stripe to get paid.")}
					{:else}
						{tr("Connect a bank account to receive card payments. Stripe checks your identity and bank details; we never see them.")}
					{/if}
				</span>
			</span>
			{#if acct.canManage}
				{#if acct.status === 'none' || acct.status === 'onboarding' || acct.status === 'action'}
					<button class="small primary" disabled={busy} onclick={() => open('onboard')}>
						{acct.status === 'none' ? tr("Set up payouts") : acct.status === 'onboarding' ? tr("Finish setup") : tr("Update details")}
					</button>
				{:else if acct.provider === 'stripe'}
					<button class="small" disabled={busy} onclick={() => open('dashboard')}>{tr("Stripe dashboard ↗")}</button>
				{/if}
			{/if}
		</div>
		{#if acct.provider === 'test'}<p class="small muted">{tr("Test mode: no money moves.")}</p>{/if}
		{#if returned && acct.status === 'pending'}<div class="small">{tr("Thanks. We’ll let you know when payouts are on.")}</div>{/if}
		{#if !acct.canManage && acct.status !== 'ready' && !usesClub}
			<p class="small muted">{kind === 'team' ? tr("The head coach can set this up.") : kind === 'club' ? tr("A club owner or treasurer can set this up.") : tr("An organization admin can set this up.")}</p>
		{/if}
		{#if error}<div class="error-box">{error}</div>{/if}
		{#if acct.recent.length}
			<div class="row small wrap" style="gap:14px">
				<span>{tr("{0} sent", [money(acct.sentCents)])}</span>
				{#if acct.heldCents}<span class="badge accent">{tr("{0} waiting", [money(acct.heldCents)])}</span>{/if}
				{#if acct.failedCents}<span class="badge warn">{tr("{0} delayed", [money(acct.failedCents)])}</span>{/if}
			</div>
			{#each shown as t (t.id)}
				<div class="row wrap line">
					<span class="grow"><span>{t.title}</span> <span class="small muted">{day(t.createdAt)}</span></span>
					<span class="bold">{money(t.amountCents)}</span>
					<span class="small {t.status === 'sent' ? 'ok' : 'muted'}">
						{#if t.status === 'sent'}{t.recipient ? tr("Sent to {0}", [t.recipient]) : tr("Sent")}
						{:else if t.status === 'reversed'}{tr("Refunded")}
						{:else if t.status === 'failed'}{tr("Retrying")}
						{:else if t.holdUntil}{tr("After the event")}
						{:else}{tr("Waiting")}{/if}
					</span>
				</div>
			{/each}
			{#if acct.recent.length > 5}
				<button class="small ghost" style="align-self:flex-start" onclick={() => (showAll = !showAll)}>{showAll ? tr("Show less") : tr("Show all")}</button>
			{/if}
		{/if}
	</section>
{/if}

<style>
	.line { gap: 10px; border-top: 1px solid var(--border); padding-top: 8px; }
	.ok { color: var(--ok); font-weight: 650; }
</style>
