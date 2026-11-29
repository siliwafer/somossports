<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { untrack } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { dateTime } from '#lib/format.ts';
	import { MATERIAL_LABEL, SUPPLY_KIND_LABEL, SUPPLY_MATERIALS } from '#lib/supplies.ts';
	import type { SupplyKind } from '#lib/types.ts';

	/** Ask Somos Sports to order wristbands, badges, cards or lanyards for this event. */
	let { data } = $props();
	const ev = $derived(data.event);
	const today = new Date().toISOString().slice(0, 10);
	// A few days before the event, if that's still ahead.
	const defaultNeedBy = untrack(() => {
		const d = new Date(Date.parse(data.event.startsAt) - 3 * 86400_000).toISOString().slice(0, 10);
		return d >= today ? d : '';
	});
	let f = $state(
		untrack(() => ({
			kind: 'wristband' as SupplyKind,
			material: 'not_sure',
			nfc: false,
			quantity: String(data.event.capacity ?? (data.event.sold || '')),
			needBy: defaultNeedBy,
			design: '',
			shipName: data.event.orgName,
			shipAddress: '',
			contactName: data.user?.name ?? '',
			contactEmail: data.user?.email ?? '',
			contactPhone: '',
			billing: 'payout' as 'payout' | 'invoice',
			notes: ''
		}))
	);
	let error = $state('');
	let busy = $state(false);

	function pickKind(k: SupplyKind) {
		f.kind = k;
		if (!SUPPLY_MATERIALS[k].includes(f.material)) f.material = 'not_sure';
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		busy = true;
		try {
			await api.post(`/ticket-events/${ev.id}/supplies`, { ...f, quantity: Number(f.quantity) });
			await goto(`/ticket-events/${ev.id}?supplies=sent`);
		} catch (err) {
			error = errorText(err);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{tr('Wristbands and badges · {0}', [ev.title])}</title></svelte:head>

<div class="stack" style="gap:16px; max-width:720px">
	<a href="/ticket-events/{ev.id}" class="back">← {ev.title}</a>
	<div>
		<h1>{tr('Wristbands and badges')}</h1>
		<p class="muted">{tr('Tell us what you need and we’ll order it for you: printed with your design, with NFC chips if you’d like, shipped to you before the event. We’ll reply with a quote before ordering anything.')}</p>
	</div>

	<div class="card pad small event">
		<span class="bold">{ev.title}</span>
		<span class="muted">{dateTime(ev.startsAt)} · {ev.venueName}</span>
		<span class="muted">{ev.capacity == null ? tr('{0} tickets sold', [ev.sold.toLocaleString()]) : tr('{0} of {1} tickets sold', [ev.sold.toLocaleString(), ev.capacity.toLocaleString()])}</span>
		<span class="muted">{tr('These details are sent with your request.')}</span>
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}

	<form class="card pad stack" onsubmit={submit}>
		<h2>{tr('What you need')}</h2>
		<div class="seg" role="radiogroup" aria-label={tr('What you need')}>
			{#each Object.keys(SUPPLY_KIND_LABEL) as k (k)}
				<button type="button" role="radio" aria-checked={f.kind === k} class:on={f.kind === k} onclick={() => pickKind(k as SupplyKind)}>{tr(SUPPLY_KIND_LABEL[k as SupplyKind])}</button>
			{/each}
		</div>
		<div class="grid-2">
			<label class="field">{tr('Material')}
				<select bind:value={f.material} required>
					{#each SUPPLY_MATERIALS[f.kind] as m (m)}<option value={m}>{tr(MATERIAL_LABEL[m])}</option>{/each}
				</select>
			</label>
			<label class="field">{tr('How many')} <input type="number" min="1" max="100000" bind:value={f.quantity} required /></label>
			<label class="field">{tr('Needed by')} <input type="date" min={today} bind:value={f.needBy} required /></label>
		</div>
		{#if f.kind !== 'lanyard'}
			<label class="row small"><input type="checkbox" bind:checked={f.nfc} /> {tr('NFC chip, so they can be tapped at the gate')}</label>
		{/if}
		<label class="field">{tr('Design')}
			<textarea bind:value={f.design} rows="3" maxlength="2000" required placeholder={tr('Colors, your logo, and any text to print, e.g. the event name and date')}></textarea>
			<span class="small muted">{tr('We’ll ask for your logo file when we reply.')}</span>
		</label>

		<h2>{tr('Shipping')}</h2>
		<label class="field">{tr('Ship to (name or organization)')} <input bind:value={f.shipName} maxlength="120" required /></label>
		<label class="field">{tr('Shipping address')} <textarea bind:value={f.shipAddress} rows="3" maxlength="500" required></textarea></label>

		<h2>{tr('Contact')}</h2>
		<div class="grid-2">
			<label class="field">{tr('Name')} <input bind:value={f.contactName} maxlength="120" required autocomplete="name" /></label>
			<label class="field">{tr('Email')} <input type="email" bind:value={f.contactEmail} maxlength="200" required autocomplete="email" /></label>
			<label class="field">{tr('Phone')} <input type="tel" bind:value={f.contactPhone} maxlength="40" required autocomplete="tel" /></label>
		</div>

		<h2>{tr('Paying')}</h2>
		<label class="row small"><input type="radio" bind:group={f.billing} value="payout" /> {tr('Take it out of this event’s ticket payouts')}</label>
		<label class="row small"><input type="radio" bind:group={f.billing} value="invoice" /> {tr('Send us an invoice')}</label>

		<label class="field">{tr('Anything else (optional)')} <textarea bind:value={f.notes} rows="3" maxlength="2000"></textarea></label>
		<div class="row"><button class="primary" disabled={busy}>{tr('Send request')}</button><a class="btn ghost" href="/ticket-events/{ev.id}">{tr('Cancel')}</a></div>
	</form>
</div>

<style>
	.event { display: flex; flex-direction: column; gap: 2px; }
	.seg { display: inline-flex; flex-wrap: wrap; border: 1px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; align-self: flex-start; }
	.seg button { border: 0; border-radius: 0; background: var(--surface); padding: 8px 16px; font-weight: 700; }
	.seg button.on { background: var(--accent); color: #fff; }
	h2 { margin-top: 8px; }
</style>
