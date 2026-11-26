<script lang="ts" module>
	export interface ChartSeat {
		id: string;
		row: string;
		seat: string;
		x: number;
		y: number;
		accessible: boolean;
		/** The tier it sells at; null when it isn't on sale. */
		tierId: string | null;
		taken?: boolean;
	}
	export interface ChartSection {
		id: string;
		name: string;
		kind: 'reserved' | 'ga';
		color: string;
		points: [number, number][];
		tierId: string | null;
		available?: number;
		seats: ChartSeat[];
	}
</script>

<script lang="ts">
	/**
	 * A seating chart coloured by price tier: for staff setting prices (click a
	 * section or a seat) and for buyers picking seats (taken seats are grey).
	 */
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { centroid } from '#lib/seating.ts';

	let {
		sections,
		tiers,
		imageUrl,
		imageWidth,
		imageHeight,
		selected = new Set<string>(),
		highlight = null,
		onseat,
		onsection
	}: {
		sections: ChartSection[];
		tiers: { id: string; color: string; name: string }[];
		imageUrl: string | null;
		imageWidth: number | null;
		imageHeight: number | null;
		selected?: Set<string>;
		highlight?: string | null;
		onseat?: (seat: ChartSeat, section: ChartSection) => void;
		onsection?: (section: ChartSection) => void;
	} = $props();

	let zoom = $state(1);
	const W = 1000;
	const H = $derived(imageWidth && imageHeight ? Math.round((W * imageHeight) / imageWidth) : 625);
	const R = 4;
	const color = (tierId: string | null) => tiers.find((t) => t.id === tierId)?.color ?? null;
	const px = (p: [number, number]) => `${p[0] * W},${p[1] * H}`;
</script>

<div class="wrap">
	<div class="row zoom">
		<button class="small ghost" aria-label={tr('Zoom out')} disabled={zoom <= 1} onclick={() => (zoom = Math.max(1, zoom / 1.5))}>−</button>
		<span class="small muted">{Math.round(zoom * 100)}%</span>
		<button class="small ghost" aria-label={tr('Zoom in')} disabled={zoom >= 6} onclick={() => (zoom = Math.min(6, zoom * 1.5))}>+</button>
	</div>
	<div class="scroller" style="aspect-ratio:{W} / {H}">
		<div class="canvas" style="width:{zoom * 100}%; aspect-ratio:{W} / {H}">
			{#if imageUrl}<img src={imageUrl} alt="" draggable="false" />{/if}
			<svg viewBox="0 0 {W} {H}" role="application" aria-label={tr('Seating chart')}>
				{#each sections as s (s.id)}
					{@const c = centroid(s.points)}
					{@const tc = color(s.tierId)}
					<g class="section" class:off={!tc && !s.seats.some((x) => x.tierId)} class:hl={highlight === s.id}>
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<polygon points={s.points.map(px).join(' ')} style="--c:{tc ?? s.color}" onclick={() => onsection?.(s)} role="button" tabindex="-1" aria-label={s.name} />
						{#each s.seats as x (x.id)}
							{@const sc = color(x.tierId)}
							<!-- svelte-ignore a11y_click_events_have_key_events -->
							<circle
								cx={x.x * W}
								cy={x.y * H}
								r={R}
								class="seat"
								class:taken={x.taken}
								class:none={!sc}
								class:acc={x.accessible}
								class:on={selected.has(x.id)}
								style="--c:{sc ?? '#9aa3ad'}"
								onclick={(e) => (e.stopPropagation(), onseat?.(x, s))}
								role="button"
								tabindex="-1"
								aria-label={tr('{0} · Row {1}, seat {2}', [s.name, x.row, x.seat])}
							><title>{tr('{0} · Row {1}, seat {2}', [s.name, x.row, x.seat])}{x.accessible ? ` · ${tr('Wheelchair space')}` : ''}</title></circle>
						{/each}
						<text x={c[0] * W} y={c[1] * H} class="label">{s.name}</text>
						{#if s.kind === 'ga' && s.available !== undefined}<text x={c[0] * W} y={c[1] * H + 16} class="label sub">{tr('{0} left', [s.available])}</text>{/if}
					</g>
				{/each}
			</svg>
		</div>
	</div>
</div>

<style>
	.wrap { display: block; }
	.wrap .zoom { margin-bottom: 6px; }
	.zoom { gap: 6px; align-items: center; justify-content: flex-end; }
	.scroller { flex: none; overflow: auto; max-height: 70vh; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-2, #f3f4f1); }
	.canvas { position: relative; min-width: 100%; }
	.canvas img, .canvas svg { position: absolute; inset: 0; width: 100%; height: 100%; user-select: none; }
	.section polygon { fill: color-mix(in srgb, var(--c) 24%, transparent); stroke: var(--c); stroke-width: 2; cursor: pointer; }
	.section.off polygon { fill: rgba(120, 120, 120, 0.12); stroke: #9aa3ad; stroke-dasharray: 5 4; }
	.section.hl polygon { stroke-width: 4; fill: color-mix(in srgb, var(--c) 38%, transparent); }
	.seat { fill: var(--c); stroke: #fff; stroke-width: 0.8; cursor: pointer; }
	.seat.acc { stroke: #1d4ed8; stroke-width: 1.6; }
	.seat.none { fill: #fff; stroke: #9aa3ad; opacity: 0.7; }
	.seat.taken { fill: #c3c7cd; stroke: #fff; cursor: not-allowed; }
	.seat.on { stroke: #111; stroke-width: 2.6; r: 5.5; }
	.label { font: 700 15px var(--display, system-ui); text-anchor: middle; dominant-baseline: middle; fill: #111; paint-order: stroke; stroke: rgba(255, 255, 255, 0.85); stroke-width: 4px; pointer-events: none; }
	.label.sub { font-size: 11px; font-weight: 600; }
</style>
