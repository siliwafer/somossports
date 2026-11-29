<script lang="ts">
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { dateTime } from '#lib/format.ts';

	/** Card disputes (chargebacks), soonest evidence deadline first. Evidence is submitted in Stripe; keep notes here. */
	type Row = { id: string; chargeId: string | null; amountCents: number; reason: string | null; status: string; evidenceDueBy: string | null; sourceKind: string | null; sourceId: string | null; payeeKind: string | null; payeeId: string | null; payeeName: string | null; payerUserId: string | null; payerName: string | null; note: string | null; createdAt: string };
	let rows = $state<Row[]>([]);
	let all = $state(false);
	let error = $state('');
	let notes = $state<Record<string, string>>({});
	let saved = $state('');

	async function load() {
		try {
			rows = await api.get<Row[]>(`/ops/disputes${all ? '?all=1' : ''}`);
			notes = Object.fromEntries(rows.map((r) => [r.id, r.note ?? '']));
		} catch (e) {
			error = errorText(e);
		}
	}
	onMount(load);

	async function save(id: string) {
		try {
			await api.post(`/ops/disputes/${id}`, { note: notes[id] });
			saved = id;
		} catch (e) {
			error = errorText(e);
		}
	}
	const soon = (iso: string | null) => !!iso && Date.parse(iso) - Date.now() < 3 * 86400_000;
</script>

<svelte:head><title>Disputes · Somos Sports staff</title></svelte:head>

<div class="page-head">
	<div><span class="small muted">Somos Sports staff</span><h1>Disputes</h1></div>
	<label class="row small"><input type="checkbox" bind:checked={all} onchange={load} /> Show closed</label>
</div>
<p class="small muted">A new dispute puts whoever was paid on watch. Answer it in the Stripe dashboard before the deadline; refunding doesn’t close a dispute.</p>
{#if error}<div class="error-box">{error}</div>{/if}
<section class="card">
	<div class="tablewrap"><table>
		<thead><tr><th>Deadline</th><th class="r">Amount</th><th>For</th><th>Paid by</th><th>Paid to</th><th>Status</th><th>Note</th></tr></thead>
		<tbody>
			{#each rows as r (r.id)}
				<tr>
					<td class="small" style={soon(r.evidenceDueBy) ? 'color: var(--danger); font-weight:600' : ''}>{r.evidenceDueBy ? dateTime(r.evidenceDueBy) : '—'}<div class="tiny faint">{r.id}</div></td>
					<td class="r">${(r.amountCents / 100).toFixed(2)}</td>
					<td class="small">{r.reason ?? ''}<div class="tiny muted">{r.sourceKind ?? ''} {r.sourceId ?? ''}</div></td>
					<td class="small">{#if r.payerUserId}<a href="/ops/accounts/{r.payerUserId}">{r.payerName}</a>{:else}{r.payerName ?? ''}{/if}</td>
					<td class="small">{#if r.payeeId}<a href="/ops/orgs/{r.payeeKind}/{r.payeeId}">{r.payeeName}</a>{/if}</td>
					<td><span class="badge">{r.status.replace(/_/g, ' ')}</span></td>
					<td style="min-width:220px"><div class="row"><input bind:value={notes[r.id]} placeholder="What was sent, who was contacted" /><button class="small" onclick={() => save(r.id)}>{saved === r.id ? 'Saved' : 'Save'}</button></div></td>
				</tr>
			{:else}
				<tr><td colspan="7" class="muted">No {all ? '' : 'open '}disputes.</td></tr>
			{/each}
		</tbody>
	</table></div>
</section>
