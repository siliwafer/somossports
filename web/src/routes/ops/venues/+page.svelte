<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { api, errorText } from '#lib/client/api.ts';
	import { ago } from '#lib/format.ts';

	/** Every venue on Somos Sports, to help organizations build their seating charts. Staff can edit any of them. */
	type V = { id: string; orgId: string; orgName: string; name: string; hasChart: boolean; sectionCount: number; seatCount: number; capacity: number; eventCount: number; updatedAt: string };
	let venues = $state<V[]>([]);
	let orgs = $state<{ id: string; name: string }[]>([]);
	let filter = $state('');
	let error = $state('');
	let form = $state({ orgId: '', name: '', address: '' });

	onMount(async () => {
		try {
			({ venues, orgs } = await api.get<{ venues: V[]; orgs: { id: string; name: string }[] }>('/ops/venues'));
		} catch (e) {
			error = errorText(e);
		}
	});
	const shown = $derived(venues.filter((v) => !filter || `${v.name} ${v.orgName}`.toLowerCase().includes(filter.toLowerCase())));

	async function create(e: SubmitEvent) {
		e.preventDefault();
		try {
			const v = await api.post<{ id: string }>(`/orgs/${form.orgId}/venues`, { name: form.name, address: form.address });
			await goto(`/venues/${v.id}`);
		} catch (err) {
			error = errorText(err);
		}
	}
</script>

<svelte:head><title>Venues · Somos Sports staff</title></svelte:head>

<div class="page-head"><div><span class="small muted">Somos Sports staff</span><h1>Venues</h1></div></div>
<p class="small muted">Open any venue to edit its chart the way its organization does, plus staff tools: duplicate sections, paste seats from a spreadsheet, or copy another venue’s layout.</p>
{#if error}<div class="error-box">{error}</div>{/if}

<details class="card pad">
	<summary class="bold">Start a venue for an organization</summary>
	<form class="stack" style="margin-top:12px; max-width:560px" onsubmit={create}>
		<label class="field">Organization <select bind:value={form.orgId} required><option value="" disabled>Choose…</option>{#each orgs as o (o.id)}<option value={o.id}>{o.name}</option>{/each}</select></label>
		<label class="field">Venue name <input bind:value={form.name} required maxlength="80" /></label>
		<label class="field">Address <input bind:value={form.address} maxlength="200" /></label>
		<div><button class="primary small">Create and open</button></div>
	</form>
</details>

<input bind:value={filter} placeholder="Filter by venue or organization" />
<section class="card">
	<div class="tablewrap"><table>
		<thead><tr><th>Venue</th><th>Organization</th><th>Chart</th><th class="r">Sections</th><th class="r">Seats</th><th class="r">Capacity</th><th class="r">Events</th><th>Changed</th></tr></thead>
		<tbody>
			{#each shown as v (v.id)}
				<tr>
					<td><a class="bold" href="/venues/{v.id}">{v.name}</a></td>
					<td><a href="/ops/orgs/org/{v.orgId}">{v.orgName}</a></td>
					<td>{#if v.hasChart}<span class="badge ok">image</span>{:else}<span class="badge warn">no image</span>{/if}</td>
					<td class="r">{v.sectionCount}</td>
					<td class="r">{v.seatCount.toLocaleString()}</td>
					<td class="r">{v.capacity.toLocaleString()}</td>
					<td class="r">{v.eventCount}</td>
					<td class="small muted">{ago(v.updatedAt)}</td>
				</tr>
			{:else}
				<tr><td colspan="8" class="muted">No venues.</td></tr>
			{/each}
		</tbody>
	</table></div>
</section>
