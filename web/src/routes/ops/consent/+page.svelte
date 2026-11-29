<script lang="ts">
	import { onMount } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';

	/** Logins for players under 13 waiting on a guardian's verified consent (COPPA). */
	type Row = { playerId: string; player: string; childEmail: string; guardianId: string; guardian: string; guardianEmail: string; expired: boolean; createdAt: string; expiresAt: string };
	let rows = $state<Row[]>([]);
	let error = $state('');
	let sent = $state<Record<string, boolean>>({});

	async function load() {
		try {
			rows = await api.get<Row[]>('/ops/consent');
		} catch (e) {
			error = errorText(e);
		}
	}
	onMount(load);

	async function resend(r: Row) {
		try {
			await api.post(`/ops/consent/${r.playerId}`);
			sent[r.playerId] = true;
		} catch (e) {
			error = errorText(e);
		}
	}
</script>

<svelte:head><title>Consent · Somos Sports staff</title></svelte:head>

<div class="page-head"><div><span class="small muted">Somos Sports staff</span><h1>Parental consent</h1></div></div>
<p class="small muted">Each request was emailed to the guardian. Sending again makes a fresh 7-day link and the old one stops working. Staff can’t give consent for a family.</p>
{#if error}<div class="error-box">{error}</div>{/if}
<section class="card">
	<div class="tablewrap"><table>
		<thead><tr><th>Player</th><th>Login email</th><th>Guardian</th><th>Asked</th><th></th></tr></thead>
		<tbody>
			{#each rows as r (r.playerId + r.createdAt)}
				<tr>
					<td>{r.player}</td>
					<td class="small">{r.childEmail}</td>
					<td><a href="/ops/accounts/{r.guardianId}">{r.guardian}</a><div class="tiny muted">{r.guardianEmail}</div></td>
					<td class="small">{ago(r.createdAt)} {#if r.expired}<span class="badge warn">expired</span>{/if}</td>
					<td class="r"><button class="small" disabled={sent[r.playerId]} onclick={() => resend(r)}>{sent[r.playerId] ? 'Sent' : 'Send again'}</button></td>
				</tr>
			{:else}
				<tr><td colspan="5" class="muted">Nothing waiting.</td></tr>
			{/each}
		</tbody>
	</table></div>
</section>
