<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import { onMount, untrack } from 'svelte';
	import Logo from '#lib/components/Logo.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { money } from '#lib/money.ts';
	import type { TicketOrder } from '#lib/types.ts';
	import QRCode from 'qrcode';

	let { data } = $props();
	let order = $state<TicketOrder>(untrack(() => data.order));
	let codes = $state<Record<string, string>>({});
	let sent = $state('');
	$effect(() => {
		for (const i of order.items) if (i.qr && !codes[i.id]) QRCode.toString(i.qr, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then((svg) => (codes = { ...codes, [i.id]: svg }));
	});
	const paidTickets = $derived(order.items.filter((i) => i.qr));
	async function resend() {
		try {
			await api.post(`/public/ticket-orders/${order.id}/resend`, { token: data.token });
			sent = tr('Sent again to {0}.', [order.buyerEmail]);
		} catch (e) {
			sent = errorText(e);
		}
	}
	const when = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: order.timeZone, timeZoneName: 'short' });

	// Paid at Stripe but the confirmation hasn't landed yet: check again for a little while.
	onMount(() => {
		if (order.status !== 'pending') return;
		let tries = 0;
		const timer = setInterval(async () => {
			tries++;
			const q = data.token ? `?token=${encodeURIComponent(data.token)}` : '';
			order = await api.get<TicketOrder>(`/public/ticket-orders/${order.id}${q}`).catch(() => order);
			if (order.status !== 'pending' || tries > 20) clearInterval(timer);
		}, 3000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head><title>{tr('Your tickets · {0}', [order.eventTitle])}</title></svelte:head>

<div class="pub">
	<header>
		<div class="inner">
			<a href="/" class="brand" aria-label="Somos Sports"><Logo /></a>
			<span class="kicker">{order.orgName}</span>
			<h1>{order.eventTitle}</h1>
			<p>{when(order.startsAt)} · {order.venueName}{order.venueAddress ? `, ${order.venueAddress}` : ''}</p>
		</div>
	</header>
	<main class="inner">
		<section class="card pad stack">
			{#if order.status === 'paid'}
				<h2>{tr('You’re in!')}</h2>
				<p>{tr('Your tickets are on their way to {0}. Keep this page: it has your order.', [order.buyerEmail])}</p>
			{:else if order.status === 'pending'}
				<h2>{tr('Confirming your payment…')}</h2>
				<p class="muted">{tr('This usually takes a few seconds.')}</p>
			{:else}
				<h2>{tr('This order wasn’t completed')}</h2>
				<p class="muted">{tr('Nothing was charged and the seats went back on sale.')}</p>
				<a class="btn primary" href="/t/{order.code}">{tr('Pick tickets again')}</a>
			{/if}
		</section>
		{#if paidTickets.length}
			<div class="row wrap">
				{#if order.pdfUrl}<a class="btn small" href={order.pdfUrl} target="_blank">{tr('Download PDF')}</a>{/if}
				<button class="small ghost" onclick={resend}>{tr('Email them again')}</button>
				{#if sent}<span class="small muted">{sent}</span>{/if}
			</div>
			{#each paidTickets as i (i.id)}
				<article class="ticket">
					<div class="band">
						<span class="kicker2">{order.orgName}</span>
						<span class="t">{order.eventTitle}</span>
					</div>
					<div class="body">
						<div class="info">
							<span class="small muted">{when(order.startsAt)}</span>
							<span class="small muted">{order.venueName}</span>
							<div class="cells">
								{#if i.kind === 'parking'}
									<div><span class="lab">{tr('Parking pass')}</span><span class="val">{i.sectionName}</span></div>
								{:else}
									<div><span class="lab">{i.row ? tr('Section') : tr('Ticket')}</span><span class="val">{i.sectionName}</span></div>
								{/if}
								{#if i.kind === 'parking'}{:else if i.row && i.seat}
									<div><span class="lab">{tr('Row')}</span><span class="val">{i.row}</span></div>
									<div><span class="lab">{tr('Seat')}</span><span class="val">{i.seat}</span></div>
								{:else}
									<div><span class="lab">{tr('Admission')}</span><span class="val">{tr('General admission')}</span></div>
								{/if}
							</div>
							<span class="small">{i.tierName} · {order.buyerName}</span>
							{#if i.checkedInAt}<span class="badge ok">{tr('Checked in')}</span>{/if}
							<div class="row wrap wallets">
								{#if i.appleWalletUrl}<a class="wallet apple" href={i.appleWalletUrl}>{tr('Add to Apple Wallet')}</a>{/if}
								{#if i.googleWalletUrl}<a class="wallet google" href={i.googleWalletUrl} target="_blank" rel="noopener">{tr('Add to Google Wallet')}</a>{/if}
							</div>
						</div>
						<div class="qr">
							<!-- eslint-disable-next-line svelte/no-at-html-tags -->
							{#if codes[i.id]}{@html codes[i.id]}{/if}
							<span class="small muted">{i.id.slice(-8).toUpperCase()}</span>
						</div>
					</div>
				</article>
			{/each}
			<p class="small muted">{tr('Each ticket gets one person in, once. Keep your QR code private: whoever shows it first gets in.')}</p>
		{/if}
		{#if order.items.length}
			<section class="card pad stack">
				<h3>{tr('Order for {0}', [order.buyerName])}</h3>
				{#each order.items as i (i.id)}
					<div class="row"><span class="grow">{i.label} <span class="small muted">· {i.tierName}</span></span><span>{i.priceCents ? money(i.priceCents) : tr('Free')}</span></div>
				{/each}
				<div class="row total"><span class="grow bold">{tr('Total')}</span><span class="bold">{money(order.totalCents)}</span></div>
			</section>
		{/if}
	</main>
</div>

<style>
	.pub { min-height: 100vh; background: var(--bg); }
	.inner { max-width: 720px; margin: 0 auto; padding: 0 16px; }
	header { background: var(--ink-panel); color: var(--ink-panel-text); padding: 24px 0 28px; }
	header h1 { font-size: clamp(1.8rem, 5vw, 2.6rem); color: inherit; margin: 4px 0 6px; }
	header p { margin: 0; opacity: 0.85; }
	.brand { display: inline-block; margin-bottom: 14px; }
	.kicker { display: block; font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: #f0521c; font-size: 0.85rem; }
	main { padding-top: 20px !important; padding-bottom: 60px !important; display: flex; flex-direction: column; gap: 16px; }
	.total { border-top: 1px solid var(--border); padding-top: 8px; }
	.ticket { border-radius: 14px; overflow: hidden; border: 1px solid var(--border); background: var(--surface); }
	.band { background: var(--accent); color: #fff; padding: 12px 16px; display: flex; flex-direction: column; }
	.kicker2 { font-size: 0.72rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.85; }
	.band .t { font-family: var(--display); font-size: 1.3rem; font-weight: 800; }
	.body { display: flex; gap: 16px; padding: 14px 16px; flex-wrap: wrap; }
	.info { display: flex; flex-direction: column; gap: 4px; flex: 1 1 220px; min-width: 0; }
	.cells { display: flex; gap: 18px; margin: 8px 0 4px; }
	.cells div { display: flex; flex-direction: column; }
	.lab { font-size: 0.7rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted, #6b7280); }
	.val { font-family: var(--display); font-size: 1.5rem; font-weight: 800; }
	.qr { display: flex; flex-direction: column; align-items: center; gap: 4px; flex: 0 0 170px; }
	.qr :global(svg) { width: 170px; height: 170px; background: #fff; border-radius: 8px; }
	.wallets { gap: 8px; margin-top: 8px; }
	.wallet { display: inline-block; padding: 7px 12px; border-radius: 8px; font-size: 0.85rem; font-weight: 600; text-decoration: none; color: #fff; }
	.wallet.apple { background: #000; }
	.wallet.google { background: #1f1f1f; }
</style>
