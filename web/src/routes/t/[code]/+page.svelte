<script lang="ts">
	import { tr, dateLocale } from '#lib/i18n/index.svelte.ts';
	import { page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import Logo from '#lib/components/Logo.svelte';
	import ReportDialog from '#lib/components/ReportDialog.svelte';
	import TicketChart, { type ChartSeat, type ChartSection } from '#lib/components/TicketChart.svelte';
	import { api, errorText, ApiFailure } from '#lib/client/api.ts';
	import { money } from '#lib/money.ts';
	import type { PlacedOrder, PublicTicketEvent } from '#lib/types.ts';
	import Seo from '#lib/components/Seo.svelte';
	import { SITE, SITE_NAME, OG_IMAGE } from '#lib/seo.ts';

	let { data } = $props();
	let ev = $state<PublicTicketEvent>(untrack(() => data.event));
	let seats = $state(new Set<string>());
	let ga = $state<Record<string, number>>({});
	/** General admission and parking bought by count: tierId → how many. */
	let qty = $state<Record<string, number>>({});
	let name = $state(untrack(() => page.data.user?.name ?? ''));
	let email = $state(untrack(() => page.data.user?.email ?? ''));
	let error = $state('');
	let notice = $state('');
	let busy = $state(false);
	let focus = $state<string | null>(null);

	// In the event's own time zone, so the server-rendered page (UTC) and every visitor agree.
	const when = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: ev.timeZone, timeZoneName: 'short' });
	const tier = (id: string | null) => ev.tiers.find((t) => t.id === id);
	const gaSections = $derived(ev.sections.filter((s) => s.kind === 'ga' && s.tierId));
	const admissionTypes = $derived(ev.tiers.filter((t) => t.kind === 'admission'));
	const parkingTypes = $derived(ev.tiers.filter((t) => t.kind === 'parking'));
	const seatingTiers = $derived(ev.tiers.filter((t) => t.kind === 'seating'));
	const showChart = $derived(ev.sections.some((s) => s.tierId || s.seats.some((x) => x.tierId)));
	const chosen = $derived.by(() => {
		const lines: { key: string; label: string; tierName: string; price: number }[] = [];
		for (const s of ev.sections)
			for (const x of s.seats)
				if (seats.has(x.id)) {
					const t = tier(x.tierId);
					if (t) lines.push({ key: x.id, label: tr('{0} · Row {1}, seat {2}', [s.name, x.row, x.seat]), tierName: t.name, price: t.priceCents });
				}
		for (const s of gaSections) {
			const n = ga[s.id] ?? 0;
			const t = tier(s.tierId)!;
			if (n) lines.push({ key: s.id, label: n === 1 ? tr('{0} · General admission', [s.name]) : tr('{0} · General admission × {1}', [s.name, n]), tierName: t.name, price: t.priceCents * n });
		}
		for (const t of [...admissionTypes, ...parkingTypes]) {
			const n = qty[t.id] ?? 0;
			if (!n) continue;
			const name = t.kind === 'parking' ? tr('Parking · {0}', [t.name]) : tr('General admission · {0}', [t.name]);
			lines.push({ key: t.id, label: n === 1 ? name : `${name} × ${n}`, tierName: t.description ?? '', price: t.priceCents * n });
		}
		return lines;
	});
	const count = $derived(seats.size + Object.values(ga).reduce((a, n) => a + n, 0) + admissionTypes.reduce((a, t) => a + (qty[t.id] ?? 0), 0));
	const cars = $derived(parkingTypes.reduce((a, t) => a + (qty[t.id] ?? 0), 0));
	const picked = $derived(count + cars);
	const total = $derived(chosen.reduce((a, l) => a + l.price, 0));

	function pickSeat(x: ChartSeat, s: ChartSection) {
		error = '';
		if (!ev.onSale || x.taken || !x.tierId) return;
		const next = new Set(seats);
		if (next.has(x.id)) next.delete(x.id);
		else if (count >= ev.maxPerOrder) return (error = tr('You can buy up to {0} tickets at a time.', [ev.maxPerOrder]));
		else next.add(x.id);
		seats = next;
		focus = s.id;
	}
	function pickSection(s: ChartSection) {
		focus = s.id;
		if (s.kind === 'ga' && s.tierId && ev.onSale && !(ga[s.id] ?? 0)) setGa(s.id, 1);
	}
	function setGa(id: string, n: number) {
		error = '';
		const s = ev.sections.find((x) => x.id === id)!;
		const others = count - (ga[id] ?? 0);
		n = Math.max(0, Math.min(n, s.available, ev.maxPerOrder - others));
		ga = { ...ga, [id]: n };
	}

	/** Set how many of an admission or parking type, within what's left and the per-order limit. */
	function setQty(id: string, n: number) {
		error = '';
		const t = ev.tiers.find((x) => x.id === id)!;
		const others = (t.kind === 'parking' ? cars : count) - (qty[id] ?? 0);
		let max = ev.maxPerOrder - others;
		if (t.available != null) max = Math.min(max, t.available);
		if (t.kind === 'admission' && ev.admissionLeft != null) max = Math.min(max, ev.admissionLeft - (admissionTypes.reduce((a, x) => a + (qty[x.id] ?? 0), 0) - (qty[id] ?? 0)));
		qty = { ...qty, [id]: Math.max(0, Math.min(n, max)) };
	}
	const left = (t: { available?: number | null }) => (t.available == null ? '' : t.available ? tr('{0} left', [t.available]) : tr('Sold out'));

	async function refresh() {
		ev = await api.get<PublicTicketEvent>(`/public/tickets/${ev.code}`);
		// Drop anything someone else took meanwhile.
		const open = new Set(ev.sections.flatMap((s) => s.seats.filter((x) => !x.taken && x.tierId).map((x) => x.id)));
		seats = new Set([...seats].filter((id) => open.has(id)));
	}

	async function buy(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		busy = true;
		try {
			const res = await api.post<PlacedOrder>(`/public/tickets/${ev.code}/orders`, {
				seats: [...seats],
				ga: Object.entries(ga).filter(([, n]) => n > 0).map(([sectionId, qty]) => ({ sectionId, qty })),
				types: Object.entries(qty).filter(([, n]) => n > 0).map(([tierId, n]) => ({ tierId, qty: n })),
				name,
				email
			});
			location.href = res.url;
		} catch (err) {
			error = errorText(err);
			if (err instanceof ApiFailure && err.status === 409) await refresh().catch(() => {});
			busy = false;
		}
	}

	onMount(async () => {
		// Back from a cancelled checkout: let the held seats go now.
		const cancel = page.url.searchParams.get('cancel');
		const token = page.url.searchParams.get('token');
		if (cancel && token) {
			await api.del(`/public/ticket-orders/${cancel}?token=${encodeURIComponent(token)}`).catch(() => {});
			history.replaceState(null, '', location.pathname);
			notice = tr('Checkout was cancelled and your seats were let go. Pick again whenever you’re ready.');
			await refresh().catch(() => {});
		}
	});

	// Search engines: the event with its prices, so it can show in event results.
	const seoTitle = $derived(tr("{0} tickets · {1}", [ev.title, ev.venueName]));
	const seoDescription = $derived(
		[`${when(ev.startsAt)} · ${ev.venueName}${ev.venueAddress ? `, ${ev.venueAddress}` : ''}.`, tr("Tickets from {0}.", [ev.orgName]), ev.description ?? ''].filter(Boolean).join(' ')
	);
	const past = $derived(Date.parse(ev.startsAt) < Date.now());
	const structured = $derived.by(() => {
		const url = `${SITE}/t/${ev.code}`;
		const availability = (left: number | null | undefined) =>
			!ev.onSale ? 'https://schema.org/SoldOut' : left === 0 ? 'https://schema.org/SoldOut' : left != null && left < 20 ? 'https://schema.org/LimitedAvailability' : 'https://schema.org/InStock';
		const offers = ev.tiers
			.filter((t) => t.kind !== 'parking')
			.map((t) => ({ '@type': 'Offer', name: t.name, price: (t.priceCents / 100).toFixed(2), priceCurrency: 'USD', availability: availability(t.kind === 'seating' ? null : t.available), url, validThrough: ev.startsAt }));
		return [
			{
				'@type': 'Event',
				name: ev.title,
				...(ev.description ? { description: ev.description } : {}),
				startDate: ev.startsAt,
				...(ev.doorsAt ? { doorTime: ev.doorsAt } : {}),
				eventStatus: ev.status === 'cancelled' ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
				eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
				location: { '@type': 'Place', name: ev.venueName, address: ev.venueAddress ?? ev.venueName },
				organizer: { '@type': 'Organization', name: ev.orgName },
				image: [OG_IMAGE.url],
				url,
				...(offers.length ? { offers } : {})
			},
			{
				'@type': 'BreadcrumbList',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${SITE}/` },
					{ '@type': 'ListItem', position: 2, name: ev.title, item: url }
				]
			}
		];
	});
</script>

<Seo title={seoTitle} description={seoDescription} noindex={past} data={structured} />

<div class="pub">
	<header>
		<div class="inner">
			<a href="/" class="brand" aria-label="Somos Sports"><Logo /></a>
			<span class="kicker">{ev.orgName}</span>
			<h1>{ev.title}</h1>
			<p>{when(ev.startsAt)} · {ev.venueName}{ev.venueAddress ? `, ${ev.venueAddress}` : ''}</p>
			{#if ev.doorsAt}<p class="small">{tr('Doors open {0}', [new Date(ev.doorsAt).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit', timeZone: ev.timeZone })])}</p>{/if}
			{#if page.data.user}<ReportDialog targetKind="ticket_event" targetId={ev.code} name={ev.title} />{/if}
		</div>
	</header>

	<main class="inner">
		{#if ev.description}<p class="about">{ev.description}</p>{/if}
		{#if notice}<div class="card pad">{notice}</div>{/if}
		{#if !ev.onSale}
			<div class="card pad bold">{ev.status === 'cancelled' ? tr('This event was cancelled.') : tr('Tickets aren’t on sale right now.')}</div>
		{/if}

		<div class="layout">
			<div class="stack chart">
				{#if admissionTypes.length}
					<section class="stack">
						<h2>{tr('Tickets')}</h2>
						{#each admissionTypes as t (t.id)}
							<div class="row ga">
								<span class="dot" style="background:{t.color}"></span>
								<span class="grow"><span class="bold">{t.name}</span> <span class="small muted">{t.priceCents ? money(t.priceCents) : tr('Free')}{left(t) ? ` · ${left(t)}` : ''}</span>{#if t.description}<br /><span class="small muted">{t.description}</span>{/if}</span>
								<button class="small" aria-label={tr('One fewer')} disabled={!ev.onSale || !(qty[t.id] ?? 0)} onclick={() => setQty(t.id, (qty[t.id] ?? 0) - 1)}>−</button>
								<span class="qty">{qty[t.id] ?? 0}</span>
								<button class="small" aria-label={tr('One more')} disabled={!ev.onSale || t.available === 0 || count >= ev.maxPerOrder} onclick={() => setQty(t.id, (qty[t.id] ?? 0) + 1)}>+</button>
							</div>
						{/each}
					</section>
				{/if}
				{#if showChart}
					<div class="row wrap legend">
						{#each seatingTiers as t (t.id)}<span class="chip"><span class="dot" style="background:{t.color}"></span>{t.name} · {t.priceCents ? money(t.priceCents) : tr('Free')}</span>{/each}
						<span class="chip"><span class="dot taken"></span>{tr('Taken')}</span>
					</div>
					<TicketChart sections={ev.sections} tiers={seatingTiers} imageUrl={ev.imageUrl} imageWidth={ev.imageWidth} imageHeight={ev.imageHeight} selected={seats} highlight={focus} onseat={pickSeat} onsection={pickSection} />
					<p class="small muted">{tr('Tap seats to pick them. General admission areas are below.')}</p>
				{/if}
				{#if gaSections.length}
					<div class="stack">
						{#each gaSections as s (s.id)}
							{@const t = tier(s.tierId)!}
							<div class="row ga" class:hl={focus === s.id}>
								<span class="grow"><span class="bold">{s.name}</span> <span class="small muted">{tr('General admission · {0}', [t.priceCents ? money(t.priceCents) : tr('Free')])} · {s.available ? tr('{0} left', [s.available]) : tr('Sold out')}</span></span>
								<button class="small" aria-label={tr('One fewer')} disabled={!ev.onSale || !(ga[s.id] ?? 0)} onclick={() => setGa(s.id, (ga[s.id] ?? 0) - 1)}>−</button>
								<span class="qty">{ga[s.id] ?? 0}</span>
								<button class="small" aria-label={tr('One more')} disabled={!ev.onSale || !s.available || count >= ev.maxPerOrder} onclick={() => setGa(s.id, (ga[s.id] ?? 0) + 1)}>+</button>
							</div>
						{/each}
					</div>
				{/if}
				{#if parkingTypes.length}
					<section class="stack">
						<h2>{tr('Parking')}</h2>
						<p class="small muted">{tr('One pass per vehicle. You can buy parking on its own.')}</p>
						{#each parkingTypes as t (t.id)}
							<div class="row ga">
								<span class="dot" style="background:{t.color}"></span>
								<span class="grow"><span class="bold">{t.name}</span> <span class="small muted">{t.priceCents ? money(t.priceCents) : tr('Free')}{left(t) ? ` · ${left(t)}` : ''}</span></span>
								<button class="small" aria-label={tr('One fewer')} disabled={!ev.onSale || !(qty[t.id] ?? 0)} onclick={() => setQty(t.id, (qty[t.id] ?? 0) - 1)}>−</button>
								<span class="qty">{qty[t.id] ?? 0}</span>
								<button class="small" aria-label={tr('One more')} disabled={!ev.onSale || t.available === 0 || cars >= ev.maxPerOrder} onclick={() => setQty(t.id, (qty[t.id] ?? 0) + 1)}>+</button>
							</div>
						{/each}
					</section>
				{/if}
			</div>

			<form class="card pad stack cart" onsubmit={buy}>
				<h2>{tr('Your tickets')}</h2>
				{#each chosen as l (l.key)}
					<div class="row line"><span class="grow">{l.label}<br /><span class="small muted">{l.tierName}</span></span><span class="bold">{l.price ? money(l.price) : tr('Free')}</span></div>
				{:else}
					<p class="small muted">{tr('Nothing picked yet.')}</p>
				{/each}
				{#if picked}
					<div class="row total"><span class="grow bold">{tr('Total')}</span><span class="bold">{money(total)}</span></div>
					<p class="small muted">{tr('Includes all fees.')}</p>
					<label class="field">{tr('Name')} <input bind:value={name} required maxlength="80" autocomplete="name" /></label>
					<label class="field">{tr('Email for your tickets')} <input type="email" bind:value={email} required maxlength="200" autocomplete="email" /></label>
				{/if}
				{#if error}<div class="error-box">{error}</div>{/if}
				<button class="primary" disabled={!ev.onSale || !picked || busy}>{busy ? tr('One moment…') : total ? tr('Continue to payment') : tr('Get tickets')}</button>
				<p class="small muted">{tr('We hold your tickets for {0} minutes while you pay.', [30])}</p>
			</form>
		</div>
	</main>
</div>

<style>
	.pub { min-height: 100vh; background: var(--bg); }
	.inner { max-width: 1100px; margin: 0 auto; padding: 0 16px; }
	header { background: var(--ink-panel); color: var(--ink-panel-text); padding: 24px 0 28px; }
	header h1 { font-size: clamp(2rem, 5vw, 3rem); color: inherit; margin: 4px 0 6px; }
	header p { margin: 0; opacity: 0.85; }
	.brand { display: inline-block; margin-bottom: 14px; }
	.kicker { display: block; font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: #f0521c; font-size: 0.85rem; }
	main { padding-top: 20px !important; padding-bottom: 60px !important; display: flex; flex-direction: column; gap: 16px; }
	.about { max-width: 720px; white-space: pre-line; }
	.layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 18px; align-items: start; }
	@media (max-width: 860px) { .layout { grid-template-columns: 1fr; } }
	.cart { position: sticky; top: 16px; }
	.legend { gap: 8px; }
	.chip { display: inline-flex; align-items: center; gap: 6px; font-size: 0.85rem; border: 1px solid var(--border); border-radius: 999px; padding: 3px 10px; }
	.dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
	.dot.taken { background: #c3c7cd; }
	.ga { gap: 8px; align-items: center; padding: 8px; border: 1px solid var(--border); border-radius: var(--radius-sm); }
	.ga.hl { border-color: var(--accent); }
	.qty { min-width: 24px; text-align: center; font-weight: 700; }
	.line { gap: 8px; align-items: flex-start; }
	.total { border-top: 1px solid var(--border); padding-top: 8px; }
</style>
