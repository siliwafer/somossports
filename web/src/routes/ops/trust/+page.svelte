<script lang="ts">
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';

	/** Organizations and teams that collect money and need a look: on watch, frozen, disputed, reported, or new and selling tickets. */
	type Row = { kind: 'org' | 'team'; id: string; name: string; trust: string; trust_note: string | null; verified_at: string | null; created_at: string; disputes: number; open_reports: number; held_cents: number };
	let rows = $state<Row[]>([]);
	let error = $state('');
	onMount(async () => {
		try {
			rows = await api.get<Row[]>('/ops/trust');
		} catch (e) {
			error = errorText(e);
		}
	});
</script>

<svelte:head><title>Orgs &amp; teams · Somos Sports staff</title></svelte:head>

<div class="page-head"><div><span class="small muted">Somos Sports staff</span><h1>Organizations &amp; teams</h1></div></div>
<p class="small muted">Frozen: payouts are held and nobody can start paying them (tickets, dues, registration) until you unfreeze. Watch: nothing changes for them. Search for any organization or team from Accounts.</p>
{#if error}<div class="error-box">{error}</div>{/if}
<section class="card">
	<div class="tablewrap"><table>
		<thead><tr><th>Name</th><th>Trust</th><th class="r">Disputes</th><th class="r">Open reports</th><th class="r">Held</th><th>Created</th></tr></thead>
		<tbody>
			{#each rows as r (r.kind + r.id)}
				<tr>
					<td><a class="bold" href="/ops/orgs/{r.kind}/{r.id}">{r.name}</a> <span class="small muted">{r.kind === 'org' ? 'organization' : 'team'}</span>{#if r.verified_at} <span class="badge ok">verified</span>{/if}</td>
					<td><span class="badge" class:danger={r.trust === 'frozen'} class:warn={r.trust === 'watch'}>{r.trust}</span>{#if r.trust_note}<div class="tiny muted">{r.trust_note}</div>{/if}</td>
					<td class="r">{r.disputes}</td>
					<td class="r">{r.open_reports}</td>
					<td class="r">${(Number(r.held_cents) / 100).toFixed(2)}</td>
					<td class="small muted">{ago(r.created_at)}</td>
				</tr>
			{:else}
				<tr><td colspan="6" class="muted">Nothing needs a look.</td></tr>
			{/each}
		</tbody>
	</table></div>
</section>
