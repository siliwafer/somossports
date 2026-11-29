<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';

	type Hit = { kind: string; id: string; title: string; sub: string; href: string };
	let q = $state('');
	let hits = $state<Hit[] | null>(null);
	let error = $state('');
	let busy = $state(false);

	async function run(text: string) {
		if (text.trim().length < 2) return;
		busy = true;
		error = '';
		try {
			hits = await api.get<Hit[]>(`/ops/search?q=${encodeURIComponent(text.trim())}`);
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}
	$effect(() => {
		const text = page.url.searchParams.get('q') ?? page.url.searchParams.get('order') ?? '';
		q = text;
		run(text);
	});
	const LABEL: Record<string, string> = { user: 'Account', player: 'Player', team: 'Team', club: 'Club', org: 'Organization', order: 'Ticket order', payment: 'Payment', dispute: 'Dispute' };
</script>

<svelte:head><title>Accounts · Somos Sports staff</title></svelte:head>

<div class="page-head"><div><span class="small muted">Somos Sports staff</span><h1>Accounts</h1></div></div>
<form class="row" onsubmit={(e) => (e.preventDefault(), goto(`/ops/accounts?q=${encodeURIComponent(q)}`))}>
	<input bind:value={q} placeholder="Email, name, phone, player, team, organization, order id, Stripe cs_/ch_/dp_ id" aria-label="Search" />
	<button class="primary" disabled={busy}>Search</button>
</form>
{#if error}<div class="error-box">{error}</div>{/if}
{#if hits}
	<section class="card">
		<div class="tablewrap"><table>
			<tbody>
				{#each hits as h (h.kind + h.id)}
					<tr>
						<td style="width:130px"><span class="badge">{LABEL[h.kind] ?? h.kind}</span></td>
						<td><a href={h.href} class="bold">{h.title}</a><div class="small muted">{h.sub}</div></td>
						<td class="small muted r">{h.id}</td>
					</tr>
				{:else}
					<tr><td class="muted">Nothing matches “{q}”.</td></tr>
				{/each}
			</tbody>
		</table></div>
	</section>
{/if}
