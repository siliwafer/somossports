<script lang="ts">
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago, dateTime } from '#lib/format.ts';
	import { MATERIAL_LABEL, SUPPLY_KIND_LABEL, SUPPLY_STATUS_LABEL } from '#lib/supplies.ts';
	import type { OpsSupplyRequest, SupplyStatus } from '#lib/types.ts';

	/** Wristband, badge, card and lanyard requests from organizations: quote, order from a supplier, ship, and bill (from payouts or by invoice). */
	let requests = $state<OpsSupplyRequest[]>([]);
	let openOnly = $state(true);
	let error = $state('');
	let notes = $state<Record<string, string>>({});

	async function load() {
		try {
			requests = await api.get<OpsSupplyRequest[]>(`/ops/supplies${openOnly ? '?status=open' : ''}`);
			notes = Object.fromEntries(requests.map((r) => [r.id, r.staffNote ?? '']));
		} catch (e) {
			error = errorText(e);
		}
	}
	onMount(load);

	async function save(r: OpsSupplyRequest, status: SupplyStatus) {
		error = '';
		try {
			const u = await api.patch<OpsSupplyRequest>(`/ops/supplies/${r.id}`, { status, staffNote: notes[r.id] });
			Object.assign(r, { status: u.status, staffNote: u.staffNote, updatedAt: u.updatedAt });
		} catch (e) {
			error = errorText(e);
		}
	}
</script>

<svelte:head><title>Supplies · Somos Sports staff</title></svelte:head>

<div class="page-head"><div><span class="small muted">Somos Sports staff</span><h1>Wristbands and badges</h1></div></div>
<p class="small muted">Requests from organizations for their ticketed events. Reply with a quote (the note goes to whoever asked, in the app), order from a supplier, then mark it shipped with tracking. Billing is their choice: out of the event’s ticket payouts, or an invoice.</p>
{#if error}<div class="error-box">{error}</div>{/if}
<label class="row small"><input type="checkbox" bind:checked={openOnly} onchange={load} /> Open requests only</label>

{#each requests as r (r.id)}
	<section class="card pad stack">
		<div class="row between wrap">
			<div>
				<span class="bold">{r.quantity.toLocaleString()} {SUPPLY_KIND_LABEL[r.kind].toLowerCase()}</span> · {MATERIAL_LABEL[r.material] ?? r.material}{r.nfc ? ' · NFC' : ''}
				<div class="small muted">Needed by <span class="bold">{r.needBy}</span> · asked {ago(r.createdAt)}{r.requestedBy ? ` by ${r.requestedBy}` : ''}</div>
			</div>
			<span class="badge {r.status === 'done' ? 'ok' : r.status === 'cancelled' ? 'warn' : ''}">{SUPPLY_STATUS_LABEL[r.status]}</span>
		</div>
		<div class="grid-2 small">
			<div>
				<div><a class="bold" href="/ticket-events/{r.ticketEventId}">{r.event.title}</a> · <a href="/ops/orgs/org/{r.orgId}">{r.orgName}</a></div>
				<div class="muted">{dateTime(r.event.startsAt)} · {r.event.venueName}</div>
				<div class="muted">{r.event.sold.toLocaleString()} sold{r.event.capacity == null ? '' : ` of ${r.event.capacity.toLocaleString()}`} when asked</div>
				<div style="margin-top:6px"><span class="muted">Design:</span> {r.design}</div>
				{#if r.notes}<div><span class="muted">Notes:</span> {r.notes}</div>{/if}
			</div>
			<div>
				<div><span class="muted">Ship to:</span> {r.shipName}</div>
				<div style="white-space:pre-line">{r.shipAddress}</div>
				<div style="margin-top:6px"><span class="muted">Contact:</span> {r.contactName} · <a href="mailto:{r.contactEmail}">{r.contactEmail}</a> · {r.contactPhone}</div>
				<div><span class="muted">Billing:</span> {r.billing === 'payout' ? 'out of ticket payouts' : 'invoice'}</div>
			</div>
		</div>
		<label class="field small">Note to the organization (quote, order number, tracking) <textarea bind:value={notes[r.id]} rows="2" maxlength="2000"></textarea></label>
		<div class="row wrap">
			{#each ['quoted', 'ordered', 'shipped', 'done', 'cancelled'] as const as s (s)}
				<button class="small {s === 'cancelled' ? 'ghost' : ''}" disabled={r.status === s && notes[r.id] === (r.staffNote ?? '')} onclick={() => save(r, s)}>{SUPPLY_STATUS_LABEL[s]}</button>
			{/each}
			<button class="small ghost" disabled={notes[r.id] === (r.staffNote ?? '')} onclick={() => save(r, r.status)}>Save note</button>
		</div>
	</section>
{:else}
	<p class="small muted">No requests{openOnly ? ' waiting' : ''}.</p>
{/each}
