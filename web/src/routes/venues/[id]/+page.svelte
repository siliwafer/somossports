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

	// Chart tools: copy a section, paste seats from a spreadsheet, copy another venue's chart.
	let tool = $state<'' | 'duplicate' | 'csv' | 'copy'>('');
	let dup = $state({ sectionId: '', dx: 5, dy: 0, name: '' });
	let csv = $state({ sectionId: '', text: '', mode: 'add' });
	let copyFrom = $state('');
	let otherVenues = $state<{ id: string; name: string; orgName?: string }[]>([]);
	const reserved = $derived(venue.sections.filter((s) => s.kind === 'reserved'));

	async function openCopy() {
		tool = 'copy';
		try {
			const list = data.ops
				? (await api.get<{ venues: { id: string; name: string; orgName: string; sectionCount: number }[] }>('/ops/venues')).venues
				: await api.get<{ id: string; name: string; sectionCount: number }[]>(`/orgs/${venue.orgId}/venues`);
			otherVenues = list.filter((v) => v.id !== venue.id && v.sectionCount > 0);
		} catch (e) {
			error = errorText(e);
		}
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
	<div class="row wrap"><a href="/orgs/{venue.orgId}" class="back">← {venue.orgName}</a>{#if data.ops}<a href="/ops/venues" class="back">· Staff: all venues</a>{/if}</div>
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

	{#if venue.canManage}
		<section class="card pad stack">
			<div class="row wrap">
				<span class="bold grow">{tr('Chart tools')}</span>
				{#if venue.sections.length}<button class="small" class:primary={tool === 'duplicate'} onclick={() => (tool = tool === 'duplicate' ? '' : 'duplicate')}>{tr('Duplicate a section')}</button>{/if}
				{#if reserved.length}<button class="small" class:primary={tool === 'csv'} onclick={() => (tool = tool === 'csv' ? '' : 'csv')}>{tr('Paste seats from a spreadsheet')}</button>{/if}
				{#if !venue.sections.length}<button class="small" class:primary={tool === 'copy'} onclick={() => (tool === 'copy' ? (tool = '') : openCopy())}>{tr('Copy another venue’s chart')}</button>{/if}
			</div>
			{#if tool === 'duplicate'}
				<form class="stack" onsubmit={(e) => (e.preventDefault(), call(() => api.post(`/venue-sections/${dup.sectionId}/duplicate`, { dx: dup.dx / 100, dy: dup.dy / 100, name: dup.name })).then((ok) => ok && (tool = '')))}>
					<div class="grid-2">
						<label class="field">{tr('Section')} <select bind:value={dup.sectionId} required><option value="" disabled>{tr('Choose…')}</option>{#each venue.sections as s (s.id)}<option value={s.id}>{s.name}</option>{/each}</select></label>
						<label class="field">{tr('New name')} <input bind:value={dup.name} placeholder={tr('“{0} copy”', [venue.sections.find((s) => s.id === dup.sectionId)?.name ?? ''])} maxlength="60" /></label>
						<label class="field">{tr('Move right (% of the chart)')} <input type="number" step="0.5" min="-100" max="100" bind:value={dup.dx} /></label>
						<label class="field">{tr('Move down (% of the chart)')} <input type="number" step="0.5" min="-100" max="100" bind:value={dup.dy} /></label>
					</div>
					<div><button class="primary small" disabled={busy}>{tr('Duplicate')}</button></div>
				</form>
			{:else if tool === 'csv'}
				<form class="stack" onsubmit={(e) => (e.preventDefault(), call(() => api.post(`/venue-sections/${csv.sectionId}/seats-csv`, { csv: csv.text, mode: csv.mode })).then((ok) => ok && ((tool = ''), (csv.text = ''))))}>
					<p class="small muted">{tr('One seat per line: row, seat, x, y, and optionally “accessible”. x and y are fractions of the chart (0 to 1) or pixels of the chart image. A heading line is skipped.')}</p>
					<div class="grid-2">
						<label class="field">{tr('Section')} <select bind:value={csv.sectionId} required><option value="" disabled>{tr('Choose…')}</option>{#each reserved as s (s.id)}<option value={s.id}>{s.name} ({s.seats.length})</option>{/each}</select></label>
						<label class="field">{tr('Existing seats')} <select bind:value={csv.mode}><option value="add">{tr('Keep them, add or update these')}</option><option value="replace">{tr('Replace them with these')}</option></select></label>
					</div>
					<textarea rows="8" bind:value={csv.text} placeholder={'row,seat,x,y,accessible\nA,1,0.412,0.300\nA,2,0.418,0.300,yes'} required style="font-family: ui-monospace, monospace"></textarea>
					<div><button class="primary small" disabled={busy}>{tr('Add seats')}</button></div>
				</form>
			{:else if tool === 'copy'}
				<form class="row wrap" onsubmit={(e) => (e.preventDefault(), call(() => api.post(`/venues/${venue.id}/copy-layout`, { fromVenueId: copyFrom })).then((ok) => ok && (tool = '')))}>
					<select bind:value={copyFrom} required style="max-width:420px"><option value="" disabled>{tr('Choose a venue with a chart…')}</option>{#each otherVenues as v (v.id)}<option value={v.id}>{v.name}{v.orgName ? ` · ${v.orgName}` : ''}</option>{/each}</select>
					<button class="primary small" disabled={busy}>{tr('Copy image, sections and seats')}</button>
				</form>
			{/if}
		</section>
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
