<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onMount, tick } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import VideoPlayer from '#lib/components/VideoPlayer.svelte';
	import type { StreamMarker } from '#lib/types.ts';

	/**
	 * Full-screen clip trimmer: the video on top, a scrollable timeline below
	 * with start and end handles to drag, and a check mark to make the clip.
	 */
	let {
		src,
		duration,
		markers = [],
		startAt = 0,
		onCancel,
		onSave
	}: {
		src: string;
		duration: number;
		markers?: StreamMarker[];
		startAt?: number;
		onCancel: () => void;
		onSave: (clip: { start: number; end: number; title: string | null }) => Promise<void>;
	} = $props();

	const MAX = 180;
	// Room either side of the timeline so a handle at the very start or end can still be grabbed.
	const PAD = 28;
	const MIN = 1;
	const DEFAULT = 15;

	let player = $state<ReturnType<typeof VideoPlayer>>();
	let scroller = $state<HTMLDivElement>();
	let currentTime = $state(0);
	let paused = $state(true);
	let width = $state(360);
	// Pixels per second. Starts with about 40 seconds across the screen.
	let pps = $state(10);
	let title = $state('');
	let saving = $state(false);
	let error = $state('');

	const initial = (() => {
		const s = Math.max(0, Math.min(Math.floor(startAt) - 5, duration - DEFAULT));
		return { s, e: Math.min(duration, s + DEFAULT) };
	})();
	let start = $state(initial.s);
	let end = $state(initial.e);

	const len = $derived(end - start);
	const trackWidth = $derived(Math.max(width - 2 * PAD, duration * pps));
	const minPps = $derived((width - 2 * PAD) / Math.max(duration, 1));
	const maxPps = 80;

	// Label every `step` seconds, picked so labels are at least 64px apart.
	const step = $derived([1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].find((s) => s * pps >= 64) ?? 3600);
	const ticks = $derived(Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step));

	const fmt = (s: number) => {
		const h = Math.floor(s / 3600);
		const m = Math.floor((s % 3600) / 60);
		const sec = Math.floor(s % 60);
		return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
	};

	onMount(async () => {
		width = scroller?.clientWidth ?? 360;
		pps = Math.max(minPps, Math.min(maxPps, width / 40));
		await tick();
		centerOn((start + end) / 2);
		setTimeout(() => player?.seek(start), 300);
	});

	function centerOn(t: number) {
		if (scroller) scroller.scrollLeft = PAD + t * pps - scroller.clientWidth / 2;
	}

	function zoom(factor: number) {
		const mid = scroller ? (scroller.scrollLeft + scroller.clientWidth / 2) / pps : start;
		pps = Math.max(minPps, Math.min(maxPps, pps * factor));
		tick().then(() => centerOn(mid));
	}

	// ---- Dragging ----
	type Grab = 'start' | 'end' | 'range';
	let grab: { kind: Grab; offset: number; pointerX: number } | null = null;
	let raf = 0;

	function timeAt(clientX: number) {
		const r = scroller!.getBoundingClientRect();
		return Math.max(0, Math.min(duration, (clientX - r.left + scroller!.scrollLeft - PAD) / pps));
	}

	function down(kind: Grab, e: PointerEvent) {
		e.preventDefault();
		e.stopPropagation();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		grab = { kind, offset: timeAt(e.clientX) - start, pointerX: e.clientX };
		player?.pause();
		cancelAnimationFrame(raf);
		raf = requestAnimationFrame(edgeScroll);
	}

	function apply(clientX: number) {
		if (!grab) return;
		const t = Math.round(timeAt(clientX) * 10) / 10;
		if (grab.kind === 'start') {
			start = Math.max(0, Math.max(end - MAX, Math.min(t, end - MIN)));
			player?.seek(start);
		} else if (grab.kind === 'end') {
			end = Math.min(duration, Math.min(start + MAX, Math.max(t, start + MIN)));
			player?.seek(end);
		} else {
			const s = Math.max(0, Math.min(duration - len, Math.round((t - grab.offset) * 10) / 10));
			end = s + len;
			start = s;
			player?.seek(start);
		}
	}

	function move(e: PointerEvent) {
		if (!grab) return;
		grab.pointerX = e.clientX;
		apply(e.clientX);
	}

	// Keep scrolling while a handle is held near either edge.
	function edgeScroll() {
		if (!grab || !scroller) return;
		const r = scroller.getBoundingClientRect();
		const edge = 36;
		const dx = grab.pointerX < r.left + edge ? -(r.left + edge - grab.pointerX) : grab.pointerX > r.right - edge ? grab.pointerX - (r.right - edge) : 0;
		if (dx) {
			scroller.scrollLeft += dx / 3;
			apply(grab.pointerX);
		}
		raf = requestAnimationFrame(edgeScroll);
	}

	function up() {
		grab = null;
		cancelAnimationFrame(raf);
	}

	function tapTrack(e: MouseEvent) {
		if (grab) return;
		player?.seek(timeAt(e.clientX));
	}

	function aroundMarker(m: StreamMarker) {
		const s = Math.max(0, m.atSeconds - 5);
		start = s;
		end = Math.min(duration, s + DEFAULT);
		centerOn((start + end) / 2);
		player?.seek(start);
	}

	function preview() {
		if (!paused) return player?.pause();
		player?.seek(currentTime >= start && currentTime < end - 0.3 ? currentTime : start, true);
	}

	function nudge(which: 'start' | 'end', by: number) {
		if (which === 'start') {
			start = Math.max(0, Math.max(end - MAX, Math.min(start + by, end - MIN)));
			player?.seek(start);
		} else {
			end = Math.min(duration, Math.min(start + MAX, Math.max(end + by, start + MIN)));
			player?.seek(end);
		}
	}

	async function save() {
		error = '';
		saving = true;
		try {
			await onSave({ start: Math.floor(start * 10) / 10, end: Math.ceil(end * 10) / 10, title: title.trim() || null });
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			saving = false;
		}
	}

	function key(e: KeyboardEvent) {
		if ((e.target as HTMLElement).tagName === 'INPUT') return;
		if (e.key === 'Escape') onCancel();
		if (e.key === ' ') (e.preventDefault(), preview());
	}
</script>

<svelte:window onkeydown={key} onresize={() => (width = scroller?.clientWidth ?? width)} />

<div class="editor" role="dialog" aria-modal="true" aria-label={tr("Make a clip")}>
	<header>
		<button class="icon" aria-label={tr("Cancel")} onclick={onCancel}><Icon name="x" size={22} /></button>
		<span class="title">{tr("New clip")}</span>
		<button class="icon done" aria-label={tr("Make clip")} disabled={saving || len < MIN} onclick={save}><Icon name="check" size={22} /></button>
	</header>

	<div class="video">
		<VideoPlayer bind:this={player} {src} bind:currentTime bind:paused clipEnd={paused ? null : end} loopFrom={start} controls={false} />
	</div>

	<div class="readout">
		<button class="play" aria-label={paused ? tr("Play clip") : tr("Pause")} onclick={preview}><Icon name={paused ? 'play' : 'pause'} size={18} /></button>
		<span class="times">
			<span class="nudge"><button aria-label={tr("Start earlier")} onclick={() => nudge('start', -1)}>‹</button>{fmt(start)}<button aria-label={tr("Start later")} onclick={() => nudge('start', 1)}>›</button></span>
			<span class="sep">–</span>
			<span class="nudge"><button aria-label={tr("End earlier")} onclick={() => nudge('end', -1)}>‹</button>{fmt(end)}<button aria-label={tr("End later")} onclick={() => nudge('end', 1)}>›</button></span>
		</span>
		<span class="len" class:over={len >= MAX}>{Math.round(len)}s</span>
		<span class="zoom">
			<button aria-label={tr("Zoom out")} onclick={() => zoom(1 / 1.6)} disabled={pps <= minPps + 0.01}><Icon name="minus" size={16} /></button>
			<button aria-label={tr("Zoom in")} onclick={() => zoom(1.6)} disabled={pps >= maxPps}><Icon name="plus" size={16} /></button>
		</span>
	</div>

	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="scroller" bind:this={scroller} onclick={tapTrack}>
		<div class="track" style="width:{trackWidth}px; margin:0 {PAD}px">
			{#each ticks as t (t)}
				<span class="tick" style="left:{t * pps}px"><span>{fmt(t)}</span></span>
			{/each}
			<div class="lane"></div>
			{#each markers as m (m.id)}
				<button
					class="marker {m.visibility}"
					style="left:{m.atSeconds * pps}px"
					title="{m.kind === 'moment' ? tr("Family moment") : m.kind}{m.label ? `: ${m.label}` : ''}"
					aria-label={tr("Clip around {0} at {1}", [m.label ?? m.kind, fmt(m.atSeconds)])}
					onclick={(e) => (e.stopPropagation(), aroundMarker(m))}
				></button>
			{/each}
			<div class="shade" style="left:0; width:{start * pps}px"></div>
			<div class="shade" style="left:{end * pps}px; right:0"></div>
			<div class="range" style="left:{start * pps}px; width:{len * pps}px" onpointerdown={(e) => down('range', e)} onpointermove={move} onpointerup={up} onpointercancel={up}></div>
			<div class="handle start" style="left:{start * pps}px" role="slider" aria-label={tr("Clip start")} aria-valuenow={start} aria-valuemin={0} aria-valuemax={duration} tabindex="0"
				onpointerdown={(e) => down('start', e)} onpointermove={move} onpointerup={up} onpointercancel={up}
				onkeydown={(e) => (e.key === 'ArrowLeft' ? nudge('start', -1) : e.key === 'ArrowRight' ? nudge('start', 1) : null)}><i></i></div>
			<div class="handle end" style="left:{end * pps}px" role="slider" aria-label={tr("Clip end")} aria-valuenow={end} aria-valuemin={0} aria-valuemax={duration} tabindex="0"
				onpointerdown={(e) => down('end', e)} onpointermove={move} onpointerup={up} onpointercancel={up}
				onkeydown={(e) => (e.key === 'ArrowLeft' ? nudge('end', -1) : e.key === 'ArrowRight' ? nudge('end', 1) : null)}><i></i></div>
			<div class="playhead" style="left:{currentTime * pps}px"></div>
		</div>
	</div>

	<div class="foot">
		{#if error}<div class="error-box">{error}</div>{/if}
		<input bind:value={title} placeholder={tr("Name this clip (optional)")} maxlength="120" />
		<p class="hint">{tr("Drag the yellow handles to set the start and end, or drag the middle to move the whole clip. Tap a dot to clip around a moment. Clips can be up to 3 minutes.")}</p>
	</div>
</div>

<style>
	.editor {
		--clip: #facc15;
		position: fixed; inset: 0; z-index: 100; background: #0b0d0c; color: #f4f1ea;
		display: flex; flex-direction: column; overscroll-behavior: contain;
	}
	header { display: flex; align-items: center; justify-content: space-between; padding: max(10px, env(safe-area-inset-top)) 12px 10px; }
	.title { font-family: var(--display); font-weight: 700; text-transform: uppercase; letter-spacing: .08em; }
	.icon { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; padding: 0; background: #1f2421; color: #f4f1ea; border: none; }
	.icon.done { background: var(--clip); color: #111; }
	.icon:disabled { opacity: .4; }
	header, .readout, .scroller, .foot { flex: none; }
	/* The video takes whatever height is left, so the timeline always fits. */
	.video { flex: 1 1 auto; min-height: 120px; width: 100%; max-width: 960px; margin: 0 auto; display: flex; }
	.video :global(video) { border-radius: 0; width: 100%; height: 100%; aspect-ratio: auto; object-fit: contain; }
	.readout { display: flex; align-items: center; gap: 12px; padding: 12px 14px 6px; max-width: 960px; width: 100%; margin: 0 auto; box-sizing: border-box; }
	.play { width: 40px; height: 40px; border-radius: 50%; padding: 0; display: grid; place-items: center; background: #f4f1ea; color: #111; border: none; flex: none; }
	.times { font-variant-numeric: tabular-nums; font-weight: 700; font-size: 1.05rem; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
	.nudge { display: inline-flex; align-items: center; gap: 2px; }
	.nudge button { background: none; border: none; color: #9ca39e; padding: 2px 6px; font-size: 1.2rem; min-height: 0; }
	.sep { color: #9ca39e; }
	.len { margin-left: auto; font-variant-numeric: tabular-nums; color: var(--clip); font-weight: 700; }
	.len.over { color: #fb923c; }
	.zoom { display: flex; gap: 6px; }
	.zoom button { width: 34px; height: 34px; padding: 0; display: grid; place-items: center; background: #1f2421; color: #f4f1ea; border: none; border-radius: 8px; min-height: 0; }
	.zoom button:disabled { opacity: .35; }

	.scroller { display: flex; overflow-x: auto; overflow-y: hidden; touch-action: pan-x; padding: 0 0 6px; scrollbar-width: thin; max-width: 960px; width: 100%; margin: 0 auto; }
	.track { position: relative; height: 108px; flex: none; }
	.scroller::after { content: ''; flex: none; width: 1px; } /* keeps the right-hand padding scrollable */
	.tick { position: absolute; top: 0; height: 16px; border-left: 1px solid #3a413d; font-size: .7rem; color: #9ca39e; font-variant-numeric: tabular-nums; }
	.tick span { position: absolute; left: 4px; top: 0; white-space: nowrap; }
	.lane { position: absolute; left: 0; right: 0; top: 30px; height: 64px; background: repeating-linear-gradient(90deg, #1b201d 0 6px, #202622 6px 12px); border-radius: 6px; }
	.marker { position: absolute; top: 20px; width: 12px; height: 12px; margin-left: -6px; border-radius: 50%; padding: 0; min-height: 0; border: 2px solid #0b0d0c; background: #f97316; z-index: 3; }
	.marker.family { background: #34d399; }
	.shade { position: absolute; top: 30px; height: 64px; background: rgba(0, 0, 0, .55); pointer-events: none; z-index: 1; }
	.range { position: absolute; top: 30px; height: 64px; box-sizing: border-box; border-top: 4px solid var(--clip); border-bottom: 4px solid var(--clip); cursor: grab; touch-action: none; z-index: 2; }
	.handle { position: absolute; top: 26px; height: 72px; width: 22px; background: var(--clip); cursor: ew-resize; touch-action: none; z-index: 4; display: grid; place-items: center; }
	.handle.start { margin-left: -22px; border-radius: 8px 0 0 8px; }
	.handle.end { border-radius: 0 8px 8px 0; }
	.handle i { width: 3px; height: 24px; border-radius: 2px; background: rgba(0, 0, 0, .45); }
	.handle:focus-visible { outline: 2px solid #fff; }
	.playhead { position: absolute; top: 22px; height: 80px; width: 2px; margin-left: -1px; background: #fff; pointer-events: none; z-index: 5; box-shadow: 0 0 4px rgba(0, 0, 0, .6); }

	.foot { padding: 8px 14px max(16px, env(safe-area-inset-bottom)); max-width: 960px; width: 100%; margin: 0 auto; box-sizing: border-box; display: flex; flex-direction: column; gap: 8px; }
	.foot input { background: #1b201d; color: #f4f1ea; border-color: #2d3430; }
	.hint { font-size: .8rem; color: #9ca39e; margin: 0; }
</style>
