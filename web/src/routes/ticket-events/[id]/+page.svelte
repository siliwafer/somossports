<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { untrack } from 'svelte';
	import TicketChart, { type ChartSeat, type ChartSection } from '#lib/components/TicketChart.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { dateTime, fromLocalInput, toLocalInput } from '#lib/format.ts';
	import { money } from '#lib/money.ts';
	import { SECTION_COLORS } from '#lib/seating.ts';
	import type { TicketEventDetail, TicketEventStatus } from '#lib/types.ts';
	import { page } from '$app/state';
	import { SUPPLY_KIND_LABEL, SUPPLY_STATUS_LABEL } from '#lib/supplies.ts';

	let { data } = $props();
	let ev = $state<TicketEventDetail>(untrack(() => data.event));
	let error = $state('');
	let busy = $state(false);
	let editing = $state<{ title: string; startsAt: string; doorsAt: string; maxPerOrder: number; description: string } | null>(null);

	type Kind = 'seating' | 'admission' | 'parking';
	type Tier = { key: string; name: string; price: string; color: string; kind: Kind; capacity: string };
	let admissionCap = $state('');
	let tiers = $state<Tier[]>([]);
	let sectionTiers = $state<Record<string, string>>({});
	let seatTiers = $state<Record<string, string | null>>({});
	let brush = $state<string>('');
	let seatMode = $state(false);
	let dirty = $state(false);

	function reset(e: TicketEventDetail) {
		tiers = e.tiers.map((t) => ({ key: t.id, name: t.name, price: (t.priceCents / 100).toFixed(2), color: t.color, kind: t.kind, capacity: t.capacity == null ? '' : String(t.capacity) }));
		admissionCap = e.admissionCapacity == null ? '' : String(e.admissionCapacity);
		sectionTiers = { ...e.sectionTiers };
		seatTiers = { ...e.seatTiers };
		brush = tiers.find((t) => t.kind === 'seating')?.key ?? '';
		dirty = false;
	}
	reset(untrack(() => data.event));

	async function call(fn: () => Promise<TicketEventDetail>) {
		error = '';
		busy = true;
		try {
			ev = await fn();
			return true;
		} catch (e) {
			error = errorText(e);
			return false;
		} finally {
			busy = false;
		}
	}

	const STATUS: Record<TicketEventStatus, string> = { draft: 'Draft', on_sale: 'On sale', closed: 'Sales closed', cancelled: 'Cancelled' };
	const publicUrl = $derived(typeof location === 'undefined' ? `/t/${ev.code}` : `${location.origin}/t/${ev.code}`);

	// ---------- Pricing ----------

	const cents = (v: string) => Math.round(Number(String(v).replace(/[$,\s]/g, '')) * 100);
	const chartTiers = $derived(tiers.filter((t) => t.kind === 'seating').map((t) => ({ id: t.key, name: t.name, color: t.color })));
	const KINDS: Record<Kind, string> = { seating: 'Seating price', admission: 'General admission', parking: 'Parking lot' };
	const chartSections = $derived<ChartSection[]>(
		ev.venue.sections.map((s) => ({
			id: s.id,
			name: s.name,
			kind: s.kind,
			color: s.color,
			points: s.points,
			tierId: sectionTiers[s.id] ?? null,
			seats: s.seats.map((x) => ({ ...x, tierId: x.id in seatTiers ? seatTiers[x.id] : (sectionTiers[s.id] ?? null) }))
		}))
	);

	function addTier(kind: Kind) {
		const key = `new${Date.now()}`;
		const name = kind === 'parking' ? tr('Lot {0}', [String.fromCharCode(65 + tiers.filter((t) => t.kind === 'parking').length)]) : kind === 'admission' ? (tiers.some((t) => t.kind === 'admission') ? tr('Child') : tr('Adult')) : tiers.some((t) => t.kind === 'seating') ? tr('Tier {0}', [tiers.length + 1]) : tr('General');
		tiers = [...tiers, { key, name, price: kind === 'parking' ? '10.00' : '20.00', color: SECTION_COLORS[tiers.length % SECTION_COLORS.length], kind, capacity: kind === 'parking' ? '100' : '' }];
		if (kind === 'seating') brush = key;
		dirty = true;
	}
	function removeTier(key: string) {
		tiers = tiers.filter((t) => t.key !== key);
		sectionTiers = Object.fromEntries(Object.entries(sectionTiers).filter(([, k]) => k !== key));
		seatTiers = Object.fromEntries(Object.entries(seatTiers).filter(([, k]) => k !== key));
		if (brush === key) brush = tiers.find((t) => t.kind === 'seating')?.key ?? '';
		dirty = true;
	}

	/** Click a section: give it the chosen tier, or take it off sale if it already has it. */
	function paintSection(s: ChartSection) {
		if (seatMode) return;
		const next = { ...sectionTiers };
		if (!brush || next[s.id] === brush) delete next[s.id];
		else next[s.id] = brush;
		sectionTiers = next;
		dirty = true;
	}
	/** In seat mode, click a seat: the chosen tier, then off sale, then back to its section's tier. */
	function paintSeat(x: ChartSeat, s: ChartSection) {
		if (!seatMode) return paintSection(s);
		const next = { ...seatTiers };
		if (!(x.id in next)) next[x.id] = brush || null;
		else if (next[x.id] !== null) next[x.id] = null;
		else delete next[x.id];
		seatTiers = next;
		dirty = true;
	}

	async function savePricing() {
		const bad = tiers.find((t) => !t.name.trim() || !Number.isFinite(cents(t.price)) || cents(t.price) < 0);
		if (bad) return (error = tr('Check the name and price of {0}.', [bad.name || tr('a tier')]));
		const lot = tiers.find((t) => t.kind === 'parking' && !(Number(t.capacity) >= 1));
		if (lot) return (error = tr('Say how many cars {0} holds.', [lot.name]));
		const capChanged = admissionCap !== (ev.admissionCapacity == null ? '' : String(ev.admissionCapacity));
		if (capChanged && !(await call(() => api.patch(`/ticket-events/${ev.id}`, { admissionCapacity: admissionCap.trim() ? Number(admissionCap) : null })))) return;
		if (
			await call(() =>
				api.put(`/ticket-events/${ev.id}/pricing`, {
					tiers: tiers.map((t) => ({ key: t.key, name: t.name.trim(), priceCents: cents(t.price), color: t.color, kind: t.kind, capacity: t.kind === 'seating' || !t.capacity.trim() ? null : Number(t.capacity) })),
					sections: sectionTiers,
					seats: seatTiers
				})
			)
		)
			reset(ev);
	}

	async function status(s: TicketEventStatus) {
		if (s === 'cancelled' && !confirm(tr('Cancel {0}? Every buyer is emailed, and nothing is paid out to you for it. Then refund the orders here.', [ev.title]))) return;
		await call(() => api.patch(`/ticket-events/${ev.id}`, { status: s }));
	}

	async function refund(o: TicketEventDetail['orders'][number]) {
		if (!confirm(tr('Refund {0}? Their tickets stop working.', [o.buyerName]))) return;
		await call(() => api.post(`/ticket-events/orders/${o.id}/refund`, {}));
	}

	async function refundAll() {
		if (!confirm(tr('Refund every paid order for {0}?', [ev.title]))) return;
		await call(() => api.post(`/ticket-events/${ev.id}/refund-all`, {}));
	}

	async function remove() {
		if (!confirm(tr('Delete {0}?', [ev.title]))) return;
		try {
			await api.del(`/ticket-events/${ev.id}`);
			await goto(`/orgs/${ev.orgId}`);
		} catch (e) {
			error = errorText(e);
		}
	}

	const sectionCount = (key: string) => Object.values(sectionTiers).filter((k) => k === key).length;
	const ORDER: Record<string, string> = { paid: 'Paid', pending: 'Paying now', refunded: 'Refunded' };
</script>

<svelte:head><title>{tr('{0} · Somos Sports', [ev.title])}</title></svelte:head>

<div class="stack" style="gap:16px">
	<a href="/orgs/{ev.orgId}" class="back">← {ev.orgName}</a>
	<div class="page-head" style="flex-direction:column; align-items:flex-start; gap:4px">
		<span class="badge {ev.status === 'on_sale' ? 'ok' : ev.status === 'cancelled' ? 'warn' : ''}">{tr(STATUS[ev.status])}</span>
		<h1>{ev.title}</h1>
		<p class="muted">{dateTime(ev.startsAt)} · {ev.venueName}{ev.doorsAt ? ` · ${tr('Doors {0}', [dateTime(ev.doorsAt)])}` : ''}</p>
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}

	<div class="tiles">
		<div class="card pad tile"><span class="n">{ev.sold.toLocaleString()}</span><span class="small muted">{ev.capacity == null ? tr('tickets sold') : tr('of {0} tickets sold', [ev.capacity.toLocaleString()])}</span></div>
		{#if ev.parkingCapacity}<div class="card pad tile"><span class="n">{ev.parkingSold.toLocaleString()}</span><span class="small muted">{tr('of {0} parking passes sold', [ev.parkingCapacity.toLocaleString()])}</span></div>{/if}
		<div class="card pad tile"><span class="n">{money(ev.grossCents)}</span><span class="small muted">{tr('in ticket sales')}</span></div>
		<div class="card pad tile"><span class="n">{ev.checkedIn.toLocaleString()}</span><span class="small muted">{tr('checked in')}</span></div>
	</div>
	{#if ev.canScan && ev.status !== 'draft'}<a class="btn primary" href="/ticket-events/{ev.id}/scan">{tr('Scan tickets')}</a>{/if}

	{#if ev.canManage}
		<div class="row wrap">
			{#if ev.status === 'draft' || ev.status === 'closed'}
				<button class="small primary" disabled={busy || dirty || !ev.paymentsReady} onclick={() => status('on_sale')}>{ev.status === 'draft' ? tr('Put on sale') : tr('Reopen sales')}</button>
			{/if}
			{#if ev.status === 'on_sale'}<button class="small" disabled={busy} onclick={() => status('closed')}>{tr('Close sales')}</button>{/if}
			{#if ev.status !== 'cancelled' && ev.status !== 'draft'}<button class="small ghost danger" disabled={busy} onclick={() => status('cancelled')}>{tr('Cancel event')}</button>{/if}
			{#if !editing}<button class="small" onclick={() => (editing = { title: ev.title, startsAt: toLocalInput(ev.startsAt), doorsAt: toLocalInput(ev.doorsAt), maxPerOrder: ev.maxPerOrder, description: ev.description ?? '' })}>{tr('Edit details')}</button>{/if}
			{#if !ev.sold}<button class="small ghost danger" onclick={remove}>{tr('Delete')}</button>{/if}
		</div>
		{#if !ev.paymentsReady}<p class="small muted">{tr('Payments aren’t set up on this server yet, so tickets can’t go on sale.')}</p>{/if}
		{#if dirty && ev.status === 'draft'}<p class="small muted">{tr('Save prices before putting tickets on sale.')}</p>{/if}
	{/if}

	{#if ev.status !== 'draft'}
		<div class="card pad row wrap">
			<span class="grow"><span class="bold">{tr('Sale page')}</span><br /><span class="small muted">{tr('Share it anywhere. Buyers don’t need an account.')}</span></span>
			<a class="btn small" href="/t/{ev.code}" target="_blank">{tr('Open')} ↗</a>
			<button class="small ghost" onclick={() => navigator.clipboard?.writeText(publicUrl)}>{tr('Copy link')}</button>
		</div>
	{/if}

	{#if ev.canManage}
		<section class="card pad stack supplies">
			<div class="row between wrap">
				<span class="grow">
					<span class="bold">{tr('Wristbands, badges and NFC')}</span><br />
					<span class="small muted">{tr('We can order wristbands, badges, cards and lanyards for this event, printed with your design and with NFC chips if you’d like. Pay from your ticket payouts or by invoice.')}</span>
				</span>
				<a class="btn small" href="/ticket-events/{ev.id}/supplies">{tr('Request wristbands or badges')}</a>
			</div>
			{#if page.url.searchParams.get('supplies') === 'sent'}<p class="small" style="color:var(--ok)">{tr('Request sent. We’ll reply with a quote before ordering anything.')}</p>{/if}
			{#each ev.supplyRequests as r (r.id)}
				<div class="row wrap order">
					<span class="grow"><span class="bold">{r.quantity.toLocaleString()} {tr(SUPPLY_KIND_LABEL[r.kind]).toLowerCase()}</span>{r.nfc ? ' · NFC' : ''} <span class="small muted">· {tr('needed by {0}', [r.needBy])}</span>{#if r.staffNote}<br /><span class="small">{r.staffNote}</span>{/if}</span>
					<span class="badge {r.status === 'done' ? 'ok' : r.status === 'cancelled' ? 'warn' : ''}">{tr(SUPPLY_STATUS_LABEL[r.status])}</span>
				</div>
			{/each}
		</section>
	{/if}

	{#if editing}
		<form class="card pad stack" onsubmit={(e) => (e.preventDefault(), call(() => api.patch(`/ticket-events/${ev.id}`, { ...editing, startsAt: fromLocalInput(editing!.startsAt), doorsAt: fromLocalInput(editing!.doorsAt) })).then((ok) => ok && (editing = null)))}>
			<div class="grid-2">
				<label class="field">{tr('Event name')} <input bind:value={editing.title} required maxlength="120" /></label>
				<label class="field">{tr('Starts')} <input type="datetime-local" bind:value={editing.startsAt} required /></label>
				<label class="field">{tr('Doors open')} <input type="datetime-local" bind:value={editing.doorsAt} /></label>
				<label class="field">{tr('Tickets per order')} <input type="number" min="1" max="50" bind:value={editing.maxPerOrder} /></label>
			</div>
			<label class="field">{tr('About the event')} <textarea bind:value={editing.description} rows="3" maxlength="2000"></textarea></label>
			<div class="row"><button class="primary small" disabled={busy}>{tr('Save')}</button><button type="button" class="small ghost" onclick={() => (editing = null)}>{tr('Cancel')}</button></div>
		</form>
	{/if}

	<section class="card pad stack">
		<div class="row between wrap">
			<h2>{tr('Tickets and parking')}</h2>
			{#if ev.canManage}<span class="small muted">{tr('What you receive per ticket.')}</span>{/if}
		</div>
		<div class="tiers">
			{#each tiers as t (t.key)}
				<div class="row wrap tier" class:on={t.kind === 'seating' && brush === t.key}>
					{#if ev.canManage}
						{#if t.kind === 'seating' && ev.hasChart}<input type="radio" name="brush" value={t.key} bind:group={brush} aria-label={tr('Use {0}', [t.name])} />{/if}
						<input type="color" bind:value={t.color} oninput={() => (dirty = true)} aria-label={tr('Color')} />
						<select bind:value={t.kind} onchange={() => (dirty = true)} aria-label={tr('Kind')} class="kind">
							{#if ev.hasChart || t.kind === 'seating'}<option value="seating">{tr(KINDS.seating)}</option>{/if}
							<option value="admission">{tr(KINDS.admission)}</option>
							<option value="parking">{tr(KINDS.parking)}</option>
						</select>
						<input class="grow name" bind:value={t.name} oninput={() => (dirty = true)} maxlength="40" aria-label={tr('Tier name')} />
						<span class="dollar">$<input bind:value={t.price} oninput={() => (dirty = true)} inputmode="decimal" aria-label={tr('Price')} /></span>
						{#if t.kind === 'seating'}
							<span class="small muted">{tr('{0} sections', [sectionCount(t.key)])}</span>
						{:else}
							<input class="cap" bind:value={t.capacity} oninput={() => (dirty = true)} inputmode="numeric" placeholder={t.kind === 'parking' ? tr('Spaces') : tr('No limit')} aria-label={t.kind === 'parking' ? tr('Spaces') : tr('Limit')} />
						{/if}
						<button class="small ghost" aria-label={tr('Remove {0}', [t.name])} onclick={() => removeTier(t.key)}>×</button>
					{:else}
						<span class="dot" style="background:{t.color}"></span><span class="grow">{t.name} <span class="small muted">· {tr(KINDS[t.kind])}{t.capacity ? ` · ${t.capacity}` : ''}</span></span><span>{money(cents(t.price))}</span>
					{/if}
				</div>
			{:else}
				<p class="small muted">{ev.hasChart ? tr('Add a seating price and click sections on the chart, or sell general admission and parking by count.') : tr('This venue has no seating chart: sell general admission (e.g. Adult, Child) and parking by count.')}</p>
			{/each}
		</div>
		{#if ev.canManage}
			<div class="row wrap">
				{#if ev.hasChart}<button class="small" onclick={() => addTier('seating')}>{tr('+ Seating price')}</button>{/if}
				<button class="small" onclick={() => addTier('admission')}>{tr('+ General admission')}</button>
				<button class="small" onclick={() => addTier('parking')}>{tr('+ Parking lot')}</button>
			</div>
			{#if tiers.some((t) => t.kind === 'admission')}
				<label class="row small wrap admcap">{tr('Limit on all general admission')} <input bind:value={admissionCap} oninput={() => (dirty = true)} inputmode="numeric" placeholder={tr('No limit')} style="width:110px" /></label>
			{/if}
			<div class="row wrap">
				{#if ev.hasChart}<label class="row small"><input type="checkbox" bind:checked={seatMode} /> {tr('Price single seats')}</label>{/if}
				<span class="grow"></span>
				{#if dirty}<button class="small ghost" onclick={() => reset(ev)}>{tr('Undo changes')}</button>{/if}
				<button class="small primary" disabled={busy || !dirty} onclick={savePricing}>{tr('Save prices')}</button>
			</div>
			{#if ev.hasChart}
				<p class="small muted">
					{seatMode
						? tr('Click a seat to give it the chosen tier; click again to take it off sale, and again to go back to its section’s price.')
						: tr('Click a section to sell it at the chosen tier; click it again to take it off sale.')}
				</p>
			{/if}
		{/if}
		{#if ev.hasChart}
			<TicketChart sections={chartSections} tiers={chartTiers} imageUrl={ev.venue.imageUrl} imageWidth={ev.venue.imageWidth} imageHeight={ev.venue.imageHeight} onsection={ev.canManage ? paintSection : undefined} onseat={ev.canManage ? paintSeat : undefined} />
		{/if}
	</section>

	{#if ev.sales.length}
		<section class="card pad stack">
			<h2>{tr('Sales')}</h2>
			{#each ev.sales as s (s.name)}<div class="row"><span class="grow">{s.name}</span><span class="small muted">{tr('{0} sold', [s.sold])}</span><span class="bold">{money(s.priceCents)}</span></div>{/each}
		</section>
	{/if}

	<section class="card pad stack">
		<div class="row between wrap"><h2>{tr('Orders')}</h2>{#if ev.canManage && ev.status === 'cancelled' && ev.orders.some((o) => o.status === 'paid')}<button class="small danger" disabled={busy} onclick={refundAll}>{tr('Refund everyone')}</button>{/if}</div>
		{#each ev.orders as o (o.id)}
			<div class="row wrap order">
				<span class="grow"><span class="bold">{o.buyerName}</span> <span class="small muted">{o.buyerEmail}</span></span>
				<span class="small">{(o.count === 1 ? tr('1 ticket') : tr('{0} tickets', [o.count]))}</span>
				<span class="bold">{money(o.priceCents)}</span>
				<span class="badge {o.status === 'paid' ? 'ok' : ''}">{tr(ORDER[o.status] ?? o.status)}</span>
				<span class="small muted">{dateTime(o.paidAt ?? o.createdAt)}</span>
				{#if ev.canManage && o.status === 'paid'}<button class="small ghost" disabled={busy} onclick={() => refund(o)}>{tr('Refund')}</button>{/if}
			</div>
		{:else}
			<p class="small muted">{tr('No orders yet.')}</p>
		{/each}
	</section>
</div>

<style>
	.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }
	.tile { display: flex; flex-direction: column; gap: 2px; }
	.tile .n { font-family: var(--display); font-size: 1.8rem; font-weight: 800; }
	.tiers { display: flex; flex-direction: column; gap: 6px; }
	.tier { gap: 8px; align-items: center; padding: 4px 6px; border-radius: var(--radius-sm); border: 1px solid transparent; }
	.tier.on { border-color: var(--accent); }
	.tier input[type='color'] { width: 32px; height: 28px; padding: 0; border: 0; background: none; }
	.tier .grow { min-width: 0; }
	.dollar { display: inline-flex; align-items: center; gap: 2px; }
	.dollar input { width: 80px; }
	.kind { width: auto; }
	.cap { width: 90px; }
	.tier .name { min-width: 120px; }
	.admcap { gap: 8px; align-items: center; }
	.dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
	.order { gap: 10px; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
	.danger { color: var(--danger, #b42318); }
</style>
