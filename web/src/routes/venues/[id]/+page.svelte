<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { untrack } from 'svelte';
	import SeatingChart from '#lib/components/SeatingChart.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import type { VenueDetail } from '#lib/types.ts';

	let { data } = $props();
	let venue = $state<VenueDetail>(untrack(() => data.venue));
	$effect(() => {
		venue = data.venue;
	});
	let error = $state('');
	let busy = $state(false);
	let editing = $state<{ name: string; address: string } | null>(null);

	async function call(fn: () => Promise<VenueDetail>) {
		error = '';
		busy = true;
		try {
			venue = await fn();
			return true;
		} catch (e) {
			error = errorText(e);
			return false;
		} finally {
			busy = false;
		}
	}

	/** Up to 2400px on the longest side. PNGs stay PNG (crisp lines) unless they're too big; photos go JPEG. */
	async function upload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		if (venue.sections.length && venue.hasChart && !confirm(tr('Replace the chart image? Sections and seats stay where they are.'))) return;
		await call(async () => {
			const bitmap = await createImageBitmap(file);
			const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
			const canvas = document.createElement('canvas');
			canvas.width = Math.round(bitmap.width * scale);
			canvas.height = Math.round(bitmap.height * scale);
			const ctx = canvas.getContext('2d')!;
			ctx.fillStyle = '#fff';
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
			let image = file.type === 'image/png' ? canvas.toDataURL('image/png') : '';
			if (!image || image.length > 5_000_000) image = canvas.toDataURL('image/jpeg', 0.88);
			return api.put<VenueDetail>(`/venues/${venue.id}/image`, { image });
		});
	}

	async function remove() {
		if (!confirm(tr('Delete {0} and its seating chart? This can’t be undone.', [venue.name]))) return;
		try {
			await api.del(`/venues/${venue.id}`);
			await goto(`/orgs/${venue.orgId}`);
		} catch (e) {
			error = errorText(e);
		}
	}
</script>

<svelte:head><title>{tr('{0} · Somos Sports', [venue.name])}</title></svelte:head>

<div class="stack" style="gap:16px">
	<a href="/orgs/{venue.orgId}" class="back">← {venue.orgName}</a>
	<div class="page-head" style="flex-direction:column; align-items:flex-start; gap:4px">
		{#if editing}
			<form class="stack" style="width:100%; max-width:520px" onsubmit={(e) => (e.preventDefault(), call(() => api.patch(`/venues/${venue.id}`, editing)).then((ok) => ok && (editing = null)))}>
				<label class="field">{tr('Venue name')} <input bind:value={editing.name} required maxlength="80" /></label>
				<label class="field">{tr('Address')} <input bind:value={editing.address} maxlength="200" /></label>
				<div class="row"><button class="primary small" disabled={busy}>{tr('Save')}</button><button type="button" class="small ghost" onclick={() => (editing = null)}>{tr('Cancel')}</button></div>
			</form>
		{:else}
			<h1>{venue.name}</h1>
			<p class="muted">{venue.address ?? ''}</p>
			<p class="small">{tr('{0} sections · capacity {1}', [venue.sectionCount, venue.capacity.toLocaleString()])}</p>
		{/if}
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}

	{#if venue.canManage}
		<div class="row wrap">
			<label class="btn small {venue.hasChart ? '' : 'primary'}">
				{venue.hasChart ? tr('Replace chart image') : tr('Upload chart image')}
				<input type="file" accept="image/png,image/jpeg,image/webp,image/heic" onchange={upload} hidden disabled={busy} />
			</label>
			{#if !editing}<button class="small" onclick={() => (editing = { name: venue.name, address: venue.address ?? '' })}>{tr('Edit details')}</button>{/if}
			<button class="small ghost danger" onclick={remove}>{tr('Delete venue')}</button>
		</div>
	{/if}

	{#if !venue.hasChart}
		<div class="card pad stack empty">
			<span class="bold">{tr('Start with a top-down image of the venue')}</span>
			<span class="small muted">{tr('A seating map, a floor plan or an aerial photo works. Then draw each section over it and fill it with rows of seats, or make it general admission.')}</span>
		</div>
	{/if}
	{#if venue.hasChart || venue.sections.length}
		<SeatingChart bind:venue editable={venue.canManage} />
	{/if}

	{#if venue.sections.length}
		<section class="card pad stack">
			<h2>{tr('Sections')}</h2>
			<div class="secs">
				{#each venue.sections as s (s.id)}
					<div class="row"><span class="dot" style="background:{s.color}"></span><span class="grow bold">{s.name}</span><span class="small muted">{s.kind === 'ga' ? tr('GA · {0}', [s.capacity]) : tr('{0} seats', [s.seats.length])}</span></div>
				{/each}
			</div>
		</section>
	{/if}
</div>

<style>
	.secs { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 6px 18px; }
	.dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
	.danger { color: var(--danger, #b42318); }
</style>
