<script lang="ts">
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { money } from '#lib/money.ts';
	import { ago } from '#lib/format.ts';

	/** Somos Sports staff: money still owed to teams and organizations, and transfers that failed. (Staff-only, English.) */
	type Row = { payeeKind: 'org' | 'team'; payeeId: string; name: string; status: 'held' | 'failed'; account: string; count: number; cents: number; oldest: string; error: string | null };
	type Ops = { provider: string | null; totals: Record<string, number>; open: Row[] };
	let data = $state<Ops | null>(null);
	let error = $state('');
	const PAGE = { org: '/orgs/', team: '/teams/' };

	onMount(async () => {
		try {
			data = await api.get<Ops>('/ops/payouts');
		} catch (e) {
			error = errorText(e);
		}
	});
</script>

<svelte:head><title>Payouts · Somos Sports</title></svelte:head>

<div class="stack" style="gap:16px; max-width:1000px">
	<div class="page-head"><div><span class="small muted">Somos Sports staff</span><h1>Payouts</h1></div></div>
	{#if error}<div class="error-box">{error}</div>{/if}
	{#if data}
		<div class="card pad row wrap small" style="gap:16px">
			<span><b>Provider:</b> {data.provider ?? 'not set up'}</span>
			<span><b>Sent:</b> {money(data.totals.sent ?? 0)}</span>
			<span><b>Waiting:</b> {money(data.totals.held ?? 0)}</span>
			<span><b>Failed:</b> {money(data.totals.failed ?? 0)}</span>
			<span><b>Refunded back:</b> {money(data.totals.reversed ?? 0)}</span>
		</div>
		<section class="card">
			<table>
				<thead><tr><th>Payee</th><th>Account</th><th>Status</th><th class="r">Payments</th><th class="r">Owed</th><th>Oldest</th></tr></thead>
				<tbody>
					{#each data.open as r (r.payeeKind + r.payeeId + r.status)}
						<tr>
							<td><a href="{PAGE[r.payeeKind]}{r.payeeId}">{r.name}</a> <span class="small muted">{r.payeeKind}</span></td>
							<td>{r.account}</td>
							<td>{r.status}{#if r.error}<br /><span class="small muted">{r.error}</span>{/if}</td>
							<td class="r">{r.count}</td>
							<td class="r">{money(r.cents)}</td>
							<td class="small muted">{ago(r.oldest)}</td>
						</tr>
					{:else}
						<tr><td colspan="6" class="muted">Nothing owed.</td></tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/if}
</div>
