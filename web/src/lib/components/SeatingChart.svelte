<script lang="ts">
	/**
	 * A venue's seating chart: the uploaded image with sections and seats drawn
	 * over it. With `editable`, it's the chart editor: draw sections, fill them
	 * with rows of seats or draw rows one at a time, drag corners and seats.
	 * Positions are fractions (0..1) of the image's width and height.
	 */
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { api, errorText } from '#lib/client/api.ts';
	import { blockCorners, blockSeats, centroid, nextLabel, rowSeats, SECTION_COLORS, type SeatSpec } from '#lib/seating.ts';
	import type { ChartPoint, VenueDetail, VenueSeat, VenueSection } from '#lib/types.ts';

	let { venue = $bindable(), editable = false }: { venue: VenueDetail; editable?: boolean } = $props();

	type Tool = 'select' | 'section' | 'row';
	let tool = $state<Tool>('select');
	let zoom = $state(1);
	let error = $state('');
	let busy = $state(false);
	let svg = $state<SVGSVGElement>();
	let hover = $state<ChartPoint | null>(null);
	let draft = $state<ChartPoint[]>([]);
	let selectedId = $state<string | null>(null);
	let seatId = $state<string | null>(null);
	let newSection = $state<{ name: string; kind: 'reserved' | 'ga'; capacity: string; color: string; points: ChartPoint[] } | null>(null);
	let fill = $state<{ rows: number; perRow: number; firstRow: string; firstSeat: number; step: number; reverse: boolean; turn: number } | null>(null);
	let row = $state<{ from: ChartPoint; to: ChartPoint | null; label: string; count: number; firstSeat: number; step: number; reverse: boolean } | null>(null);
	let drag = $state<{ kind: 'vertex'; i: number; points: ChartPoint[] } | { kind: 'seat'; id: string; at: ChartPoint } | null>(null);

	const W = 1000;
	const H = $derived(venue.imageWidth && venue.imageHeight ? Math.round((W * venue.imageHeight) / venue.imageWidth) : 625);
	const selected = $derived(venue.sections.find((s) => s.id === selectedId) ?? null);
	const seat = $derived(selected?.seats.find((s) => s.id === seatId) ?? null);
	const R = 4;

	const corners = (s: VenueSection, turn: number) => {
		const c = blockCorners(s.points);
		const k = ((turn % 4) + 4) % 4;
		return [...c.slice(k), ...c.slice(0, k)] as typeof c;
	};
	const preview = $derived.by<SeatSpec[]>(() => {
		if (selected && fill) return blockSeats(corners(selected, fill.turn), fill.rows, fill.perRow, { firstRow: fill.firstRow, firstSeat: fill.firstSeat, step: fill.step, reverse: fill.reverse });
		if (row?.to) return rowSeats(row.label, row.from, row.to, row.count, { firstSeat: row.firstSeat, step: row.step, reverse: row.reverse });
		return [];
	});

	const clamp = (n: number) => Math.min(1, Math.max(0, n));
	function at(e: PointerEvent | MouseEvent): ChartPoint {
		const r = svg!.getBoundingClientRect();
		return [Math.round(clamp((e.clientX - r.left) / r.width) * 1e5) / 1e5, Math.round(clamp((e.clientY - r.top) / r.height) * 1e5) / 1e5];
	}
	const px = (p: ChartPoint) => `${p[0] * W},${p[1] * H}`;
	const near = (a: ChartPoint, b: ChartPoint) => Math.hypot((a[0] - b[0]) * W, (a[1] - b[1]) * H) < 12 / zoom;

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

	function setTool(t: Tool) {
		tool = t;
		draft = [];
		row = null;
		fill = null;
		newSection = null;
		if (t === 'row' && selected?.kind !== 'reserved') error = tr('Pick a reserved-seating section first, then draw its rows.');
		else error = '';
	}

	// ---------- Pointer ----------

	function down(e: PointerEvent) {
		if (!editable || busy) return;
		const p = at(e);
		if (tool === 'section') {
			if (draft.length >= 3 && near(p, draft[0])) return closeDraft();
			draft = [...draft, p];
		} else if (tool === 'row') {
			if (selected?.kind !== 'reserved') return;
			if (!row || row.to) {
				const rows = [...new Set(selected.seats.map((s) => s.row))];
				row = { from: p, to: null, label: rows.length ? nextLabel(rows[rows.length - 1], 1) : 'A', count: row?.count ?? 10, firstSeat: row?.firstSeat ?? 1, step: row?.step ?? 1, reverse: row?.reverse ?? false };
			} else row = { ...row, to: p };
		}
	}

	function startVertex(e: PointerEvent, i: number) {
		if (!editable || tool !== 'select' || !selected) return;
		e.stopPropagation();
		(e.currentTarget as Element).setPointerCapture?.(e.pointerId);
		drag = { kind: 'vertex', i, points: selected.points.map((p) => [...p] as ChartPoint) };
	}

	function startSeat(e: PointerEvent, s: VenueSection, x: VenueSeat) {
		if (tool !== 'select') return;
		e.stopPropagation();
		selectedId = s.id;
		seatId = x.id;
		fill = null;
		if (!editable) return;
		(e.currentTarget as Element).setPointerCapture?.(e.pointerId);
		drag = { kind: 'seat', id: x.id, at: [x.x, x.y] };
	}

	function move(e: PointerEvent) {
		const p = at(e);
		hover = p;
		if (drag?.kind === 'vertex') drag.points[drag.i] = p;
		else if (drag?.kind === 'seat') drag.at = p;
	}

	async function up() {
		const d = drag;
		drag = null;
		if (!d || !selected) return;
		if (d.kind === 'vertex') {
			if (d.points.every((p, i) => p[0] === selected.points[i][0] && p[1] === selected.points[i][1])) return;
			await call(() => api.patch(`/venue-sections/${selected.id}`, { points: d.points }));
		} else {
			const s = selected.seats.find((x) => x.id === d.id);
			if (!s || (s.x === d.at[0] && s.y === d.at[1])) return;
			await saveSeats(selected, selected.seats.map((x) => (x.id === d.id ? { ...x, x: d.at[0], y: d.at[1] } : x)));
		}
	}

	function key(e: KeyboardEvent) {
		if (!editable || (e.target as HTMLElement)?.closest?.('input,select,textarea')) return;
		if (e.key === 'Escape') {
			draft = [];
			row = null;
			newSection = null;
		} else if (e.key === 'Enter' && tool === 'section' && draft.length >= 3) closeDraft();
		else if ((e.key === 'Backspace' || e.key === 'Delete') && tool === 'section' && draft.length) draft = draft.slice(0, -1);
		else if ((e.key === 'Backspace' || e.key === 'Delete') && seat && selected) removeSeat();
	}

	// ---------- Sections ----------

	function closeDraft() {
		newSection = { name: '', kind: 'reserved', capacity: '', color: SECTION_COLORS[venue.sections.length % SECTION_COLORS.length], points: draft };
		draft = [];
	}

	async function addSection() {
		const s = newSection!;
		const before = new Set(venue.sections.map((x) => x.id));
		if (await call(() => api.post(`/venues/${venue.id}/sections`, { name: s.name, kind: s.kind, color: s.color, points: s.points, capacity: s.kind === 'ga' ? Number(s.capacity) : undefined }))) {
			newSection = null;
			tool = 'select';
			selectedId = venue.sections.find((x) => !before.has(x.id))?.id ?? null;
			seatId = null;
		}
	}

	function pick(s: VenueSection) {
		if (tool === 'section' || drag) return;
		if (tool === 'row' && s.kind === 'reserved') {
			if (selectedId !== s.id) row = null;
		} else if (tool === 'row') return;
		if (selectedId !== s.id) fill = null;
		selectedId = s.id;
		seatId = null;
		if (tool === 'row') error = '';
	}

	async function patchSection(body: Record<string, unknown>) {
		await call(() => api.patch(`/venue-sections/${selected!.id}`, body));
	}

	async function removeSection() {
		if (!selected) return;
		if (selected.seats.length && !confirm(tr('Delete section {0} and its {1} seats?', [selected.name, selected.seats.length]))) return;
		const sid = selected.id;
		if (await call(() => api.del(`/venue-sections/${sid}`))) selectedId = null;
	}

	// ---------- Seats ----------

	const plain = (s: SeatSpec | VenueSeat) => ({ row: s.row, seat: s.seat, x: s.x, y: s.y, accessible: !!s.accessible });

	async function saveSeats(s: VenueSection, seats: (SeatSpec | VenueSeat)[]) {
		return call(() => api.put(`/venue-sections/${s.id}/seats`, { seats: seats.map(plain) }));
	}

	function startFill() {
		row = null;
		fill = { rows: 8, perRow: 16, firstRow: 'A', firstSeat: 1, step: 1, reverse: false, turn: 0 };
	}

	async function applyFill() {
		if (!selected) return;
		if (selected.seats.length && !confirm(tr('Replace the {0} seats in {1}?', [selected.seats.length, selected.name]))) return;
		if (await saveSeats(selected, preview)) fill = null;
	}

	async function applyRow() {
		if (!selected || !row?.to) return;
		const label = row.label.trim();
		const keep = selected.seats.filter((s) => s.row !== label);
		if (keep.length !== selected.seats.length && !confirm(tr('Row {0} is already there. Replace it?', [label]))) return;
		if (await saveSeats(selected, [...keep, ...preview])) row = { ...row, from: row.to, to: null, label: nextLabel(label, 1) };
	}

	async function removeSeat() {
		if (!selected || !seat) return;
		const id = seat.id;
		if (await saveSeats(selected, selected.seats.filter((s) => s.id !== id))) seatId = null;
	}

	async function toggleAccessible() {
		if (!selected || !seat) return;
		const id = seat.id;
		await saveSeats(selected, selected.seats.map((s) => (s.id === id ? { ...s, accessible: !s.accessible } : s)));
	}

	async function relabelSeat(e: SubmitEvent) {
		e.preventDefault();
		if (!selected || !seat) return;
		const f = new FormData(e.currentTarget as HTMLFormElement);
		const id = seat.id;
		await saveSeats(selected, selected.seats.map((s) => (s.id === id ? { ...s, row: String(f.get('row')), seat: String(f.get('seat')) } : s)));
		seatId = null;
	}

	async function removeRow(label: string) {
		if (!selected || !confirm(tr('Delete row {0}?', [label]))) return;
		await saveSeats(selected, selected.seats.filter((s) => s.row !== label));
		seatId = null;
	}

	const rowsOf = (s: VenueSection) => {
		const m = new Map<string, number>();
		for (const x of s.seats) m.set(x.row, (m.get(x.row) ?? 0) + 1);
		return [...m.entries()];
	};
	const shape = (s: VenueSection) => (drag?.kind === 'vertex' && s.id === selectedId ? drag.points : s.points);
	const seatAt = (x: VenueSeat): ChartPoint => (drag?.kind === 'seat' && drag.id === x.id ? drag.at : [x.x, x.y]);
	const help = $derived(
		!editable
			? ''
			: tool === 'section'
				? draft.length
					? tr('Click to add corners. Click the first corner or press Enter to finish; Backspace removes the last one.')
					: tr('Click the corners of a section on the image.')
				: tool === 'row'
					? row && !row.to
						? tr('Now click where the row ends.')
						: tr('Click where a row starts, then where it ends.')
					: tr('Click a section to edit it. Drag its corners or a seat to move them.')
	);
</script>

<svelte:window onkeydown={key} />

<div class="chart-wrap">
	{#if editable}
		<div class="row wrap tools" role="toolbar">
			<div class="seg">
				<button class="small" class:on={tool === 'select'} onclick={() => setTool('select')}>{tr('Select')}</button>
				<button class="small" class:on={tool === 'section'} onclick={() => setTool('section')}>{tr('Draw section')}</button>
				<button class="small" class:on={tool === 'row'} onclick={() => setTool('row')}>{tr('Draw row')}</button>
			</div>
			<span class="grow small muted">{help}</span>
		</div>
	{/if}
	<div class="row zoom">
		<button class="small ghost" aria-label={tr('Zoom out')} disabled={zoom <= 1} onclick={() => (zoom = Math.max(1, zoom / 1.5))}>−</button>
		<span class="small muted">{Math.round(zoom * 100)}%</span>
		<button class="small ghost" aria-label={tr('Zoom in')} disabled={zoom >= 6} onclick={() => (zoom = Math.min(6, zoom * 1.5))}>+</button>
	</div>
	{#if error}<div class="error-box">{error}</div>{/if}

	<div class="scroller">
		<div class="canvas" style="width:{zoom * 100}%; aspect-ratio:{W} / {H}">
			{#if venue.imageUrl}<img src={venue.imageUrl} alt={tr('Seating chart of {0}', [venue.name])} draggable="false" />{/if}
			<svg
				bind:this={svg}
				viewBox="0 0 {W} {H}"
				class:drawing={editable && tool !== 'select'}
				onpointerdown={down}
				onpointermove={move}
				onpointerup={up}
				onpointerleave={() => (hover = null)}
				role="application"
				aria-label={tr('Seating chart')}
			>
				{#each venue.sections as s (s.id)}
					{@const pts = shape(s)}
					{@const c = centroid(pts)}
					<g class="section" class:sel={s.id === selectedId}>
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<polygon points={pts.map(px).join(' ')} style="--c:{s.color}" onclick={() => pick(s)} role="button" tabindex="-1" aria-label={s.name} />
						{#each s.seats as x (x.id)}
							{@const p = seatAt(x)}
							{#if x.accessible}
								<rect x={p[0] * W - R} y={p[1] * H - R} width={R * 2} height={R * 2} rx="1.2" class="seat acc" class:on={x.id === seatId} style="--c:{s.color}" onpointerdown={(e) => startSeat(e, s, x)} role="presentation"><title>{tr('{0} · Row {1}, seat {2} · wheelchair space', [s.name, x.row, x.seat])}</title></rect>
							{:else}
								<circle cx={p[0] * W} cy={p[1] * H} r={R} class="seat" class:on={x.id === seatId} style="--c:{s.color}" onpointerdown={(e) => startSeat(e, s, x)} role="presentation"><title>{tr('{0} · Row {1}, seat {2}', [s.name, x.row, x.seat])}</title></circle>
							{/if}
						{/each}
						<text x={c[0] * W} y={c[1] * H} class="label" class:ga={s.kind === 'ga'}>{s.name}</text>
						{#if s.kind === 'ga'}<text x={c[0] * W} y={c[1] * H + 16} class="label sub">{tr('GA · {0}', [s.capacity])}</text>{/if}
						{#if editable && s.id === selectedId && tool === 'select'}
							{#each pts as p, i (i)}
								<circle cx={p[0] * W} cy={p[1] * H} r={7 / zoom + 2} class="handle" onpointerdown={(e) => startVertex(e, i)} role="presentation" />
							{/each}
						{/if}
					</g>
				{/each}
				{#if fill && selected}
					{@const c = corners(selected, fill.turn)}
					<line x1={c[0][0] * W} y1={c[0][1] * H} x2={c[1][0] * W} y2={c[1][1] * H} class="front" />
				{/if}
				{#each preview as p, i (i)}
					<circle cx={p.x * W} cy={p.y * H} r={R} class="ghost-seat" />
				{/each}
				{#if row}
					<line x1={row.from[0] * W} y1={row.from[1] * H} x2={(row.to ?? hover ?? row.from)[0] * W} y2={(row.to ?? hover ?? row.from)[1] * H} class="guide" />
				{/if}
				{#if draft.length}
					<polyline points={[...draft, ...(hover ? [hover] : [])].map(px).join(' ')} class="draft" />
					{#each draft as p, i (i)}<circle cx={p[0] * W} cy={p[1] * H} r={i === 0 ? 7 : 4} class="draft-pt" />{/each}
				{/if}
				{#if newSection}<polygon points={newSection.points.map(px).join(' ')} class="pending" style="--c:{newSection.color}" />{/if}
			</svg>
		</div>
	</div>

	{#if newSection}
		<form class="card pad stack" onsubmit={(e) => (e.preventDefault(), addSection())}>
			<h3>{tr('New section')}</h3>
			<div class="grid-2">
				<label class="field">{tr('Name')} <input bind:value={newSection.name} required maxlength="60" placeholder={tr('e.g. 101 or North Lawn')} /></label>
				<label class="field"
					>{tr('Seating')}
					<select bind:value={newSection.kind}>
						<option value="reserved">{tr('Reserved seats')}</option>
						<option value="ga">{tr('General admission')}</option>
					</select>
				</label>
				{#if newSection.kind === 'ga'}<label class="field">{tr('Capacity')} <input type="number" min="1" bind:value={newSection.capacity} required /></label>{/if}
			</div>
			<div class="row wrap swatches">{#each SECTION_COLORS as c (c)}<button type="button" class="swatch" class:on={newSection.color === c} style="background:{c}" aria-label={c} onclick={() => (newSection!.color = c)}></button>{/each}</div>
			<div class="row"><button class="primary small" disabled={busy}>{tr('Add section')}</button><button type="button" class="small ghost" onclick={() => (newSection = null)}>{tr('Cancel')}</button></div>
		</form>
	{/if}

	{#if row?.to && selected}
		<form class="card pad stack" onsubmit={(e) => (e.preventDefault(), applyRow())}>
			<h3>{tr('Row in {0}', [selected.name])}</h3>
			<div class="grid-2">
				<label class="field">{tr('Row')} <input bind:value={row.label} required maxlength="8" /></label>
				<label class="field">{tr('Seats')} <input type="number" min="1" max="200" bind:value={row.count} required /></label>
				<label class="field">{tr('First seat number')} <input type="number" min="0" bind:value={row.firstSeat} /></label>
				<label class="field"
					>{tr('Numbering')}
					<select bind:value={row.step}><option value={1}>{tr('1, 2, 3…')}</option><option value={2}>{tr('Every other (odd or even)')}</option></select>
				</label>
			</div>
			<label class="row small"><input type="checkbox" bind:checked={row.reverse} /> {tr('Number from the other end')}</label>
			<div class="row"><button class="primary small" disabled={busy}>{tr('Add row')}</button><button type="button" class="small ghost" onclick={() => (row = null)}>{tr('Cancel')}</button></div>
		</form>
	{/if}

	{#if selected && !newSection}
		<section class="card pad stack">
			<div class="row between wrap">
				<h3><span class="dot" style="background:{selected.color}"></span> {selected.name}</h3>
				<span class="small muted">{selected.kind === 'ga' ? tr('General admission · {0} people', [selected.capacity]) : tr('{0} seats in {1} rows', [selected.seats.length, rowsOf(selected).length])}</span>
			</div>
			{#if editable}
				<form class="row wrap" onsubmit={(e) => (e.preventDefault(), patchSection({ name: new FormData(e.currentTarget).get('name') }))}>
					<input name="name" value={selected.name} maxlength="60" style="max-width:200px" aria-label={tr('Section name')} />
					<button class="small" disabled={busy}>{tr('Rename')}</button>
				</form>
				<div class="row wrap swatches">{#each SECTION_COLORS as c (c)}<button type="button" class="swatch" class:on={selected.color === c} style="background:{c}" aria-label={c} onclick={() => patchSection({ color: c })}></button>{/each}</div>
				<div class="row wrap">
					{#if selected.kind === 'ga'}
						<form class="row" onsubmit={(e) => (e.preventDefault(), patchSection({ capacity: Number(new FormData(e.currentTarget).get('cap')) }))}>
							<input name="cap" type="number" min="1" value={selected.capacity} style="width:110px" aria-label={tr('Capacity')} />
							<button class="small" disabled={busy}>{tr('Set capacity')}</button>
						</form>
						<button class="small ghost" onclick={() => patchSection({ kind: 'reserved' })}>{tr('Make it reserved seating')}</button>
					{:else}
						<button class="small primary" onclick={startFill}>{tr('Fill with rows of seats')}</button>
						<button class="small" onclick={() => setTool('row')}>{tr('Draw a row')}</button>
						<button
							class="small ghost"
							onclick={() => {
								const cap = prompt(tr('How many people fit in {0}?', [selected!.name]));
								if (cap && (!selected!.seats.length || confirm(tr('This removes the {0} seats in {1}.', [selected!.seats.length, selected!.name])))) patchSection({ kind: 'ga', capacity: Number(cap) });
							}}>{tr('Make it general admission')}</button
						>
					{/if}
					<button class="small ghost danger" onclick={removeSection}>{tr('Delete section')}</button>
				</div>
			{/if}

			{#if fill && editable}
				<form class="stack fill" onsubmit={(e) => (e.preventDefault(), applyFill())}>
					<p class="small muted">{tr('Seats are spread evenly over the section. Row one runs along the highlighted front edge; turn it to face the field or stage.')}</p>
					<div class="grid-2">
						<label class="field">{tr('Rows')} <input type="number" min="1" max="100" bind:value={fill.rows} /></label>
						<label class="field">{tr('Seats per row')} <input type="number" min="1" max="200" bind:value={fill.perRow} /></label>
						<label class="field">{tr('First row')} <input bind:value={fill.firstRow} maxlength="8" /></label>
						<label class="field">{tr('First seat number')} <input type="number" min="0" bind:value={fill.firstSeat} /></label>
						<label class="field"
							>{tr('Numbering')}
							<select bind:value={fill.step}><option value={1}>{tr('1, 2, 3…')}</option><option value={2}>{tr('Every other (odd or even)')}</option></select>
						</label>
					</div>
					<div class="row wrap">
						<button type="button" class="small" onclick={() => (fill!.turn += 1)}>{tr('Rotate front edge')}</button>
						<label class="row small"><input type="checkbox" bind:checked={fill.reverse} /> {tr('Number from the other end')}</label>
					</div>
					<p class="small">{tr('{0} seats', [preview.length])}</p>
					<div class="row"><button class="primary small" disabled={busy || !preview.length}>{tr('Save seats')}</button><button type="button" class="small ghost" onclick={() => (fill = null)}>{tr('Cancel')}</button></div>
				</form>
			{/if}

			{#if seat}
				<div class="stack seat-box">
					<span class="bold">{tr('Row {0}, seat {1}', [seat.row, seat.seat])}{seat.accessible ? ` · ${tr('Wheelchair space')}` : ''}</span>
					{#if editable}
						<form class="row wrap" onsubmit={relabelSeat}>
							<input name="row" value={seat.row} maxlength="8" style="width:70px" aria-label={tr('Row')} />
							<input name="seat" value={seat.seat} maxlength="8" style="width:70px" aria-label={tr('Seat')} />
							<button class="small" disabled={busy}>{tr('Save')}</button>
							<button type="button" class="small ghost" onclick={toggleAccessible}>{seat.accessible ? tr('Not a wheelchair space') : tr('Wheelchair space')}</button>
							<button type="button" class="small ghost danger" onclick={removeSeat}>{tr('Delete seat')}</button>
						</form>
					{/if}
				</div>
			{/if}

			{#if selected.kind === 'reserved' && selected.seats.length}
				<div class="rows">
					{#each rowsOf(selected) as [label, n] (label)}
						<span class="chip">{tr('Row {0} · {1}', [label, n])}{#if editable}<button class="x" aria-label={tr('Delete row {0}', [label])} onclick={() => removeRow(label)}>×</button>{/if}</span>
					{/each}
				</div>
			{/if}
		</section>
	{/if}

</div>

<style>
	.chart-wrap { display: flex; flex-direction: column; gap: 10px; }
	.tools { gap: 10px; align-items: center; }
	.seg { display: inline-flex; border: 1px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; }
	.seg button { border: 0; border-radius: 0; background: var(--surface); }
	.seg button.on { background: var(--accent); color: #fff; }
	.zoom { gap: 6px; align-items: center; justify-content: flex-end; }
	.scroller { overflow: auto; max-height: 72vh; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-2, #f3f4f1); touch-action: pan-x pan-y; }
	.canvas { position: relative; min-width: 100%; }
	.canvas img, .canvas svg { position: absolute; inset: 0; width: 100%; height: 100%; user-select: none; }
	.canvas img { object-fit: fill; }
	svg.drawing { cursor: crosshair; }
	.section polygon { fill: color-mix(in srgb, var(--c) 22%, transparent); stroke: var(--c); stroke-width: 2; cursor: pointer; }
	.section.sel polygon { fill: color-mix(in srgb, var(--c) 34%, transparent); stroke-width: 3.5; }
	.seat { fill: var(--c); stroke: #fff; stroke-width: 0.8; cursor: pointer; }
	.seat.acc { fill: #1d4ed8; }
	.seat.on { stroke: #111; stroke-width: 2.2; }
	.label { font: 700 15px var(--display, system-ui); text-anchor: middle; dominant-baseline: middle; fill: #111; paint-order: stroke; stroke: rgba(255, 255, 255, 0.85); stroke-width: 4px; pointer-events: none; }
	.label.sub { font-size: 11px; font-weight: 600; }
	.handle { fill: #fff; stroke: #111; stroke-width: 1.5; cursor: grab; }
	.ghost-seat { fill: none; stroke: #111; stroke-dasharray: 2 1.5; stroke-width: 1; pointer-events: none; }
	.front { stroke: #111; stroke-width: 5; stroke-linecap: round; pointer-events: none; }
	.guide { stroke: #111; stroke-width: 1.5; stroke-dasharray: 6 4; pointer-events: none; }
	.draft { fill: none; stroke: #111; stroke-width: 2; stroke-dasharray: 6 4; pointer-events: none; }
	.draft-pt { fill: #fff; stroke: #111; stroke-width: 1.5; pointer-events: none; }
	.pending { fill: color-mix(in srgb, var(--c) 30%, transparent); stroke: var(--c); stroke-width: 2.5; stroke-dasharray: 6 4; }
	.swatches { gap: 6px; }
	.swatch { width: 24px; height: 24px; border-radius: 50%; padding: 0; border: 2px solid transparent; min-height: 0; }
	.swatch.on { border-color: var(--text, #111); box-shadow: 0 0 0 2px var(--surface) inset; }
	.dot { display: inline-block; width: 12px; height: 12px; border-radius: 50%; vertical-align: middle; }
	.fill, .seat-box { border-top: 1px solid var(--border); padding-top: 10px; }
	.rows { display: flex; flex-wrap: wrap; gap: 6px; }
	.chip { display: inline-flex; align-items: center; gap: 4px; font-size: 0.8rem; border: 1px solid var(--border); border-radius: 999px; padding: 2px 8px; }
	.chip .x { border: 0; background: none; padding: 0 2px; min-height: 0; line-height: 1; cursor: pointer; }
	.danger { color: var(--danger, #b42318); }
</style>
