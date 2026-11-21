<script lang="ts">
	import { onDestroy } from 'svelte';

	/** Plays HLS (live or recorded) or MP4. Safari plays HLS natively; other browsers use hls.js. */
	let {
		src,
		live = false,
		currentTime = $bindable(0),
		seekTo = null,
		clipEnd = null,
		loopFrom = null,
		paused = $bindable(true),
		controls = true,
		autoplay = false
	}: { src: string; live?: boolean; autoplay?: boolean; loopFrom?: number | null; paused?: boolean; controls?: boolean; currentTime?: number; seekTo?: number | null; clipEnd?: number | null } = $props();

	let video: HTMLVideoElement;
	let hls: { destroy(): void } | null = null;

	// The same video with a fresh access token isn't a new video: don't restart it.
	const bare = (u: string) => u.split('?')[0];
	let loaded = '';

	$effect(() => {
		const url = src;
		if (bare(url) === loaded) return;
		loaded = bare(url);
		hls?.destroy();
		hls = null;
		if (!video || !url) return;
		const isHls = url.includes('.m3u8');
		if (!isHls || video.canPlayType('application/vnd.apple.mpegurl')) {
			video.src = url;
			return;
		}
		import('hls.js').then(({ default: Hls }) => {
			if (!Hls.isSupported() || src !== url) return;
			const h = new Hls(live ? { liveSyncDurationCount: 2 } : {});
			h.loadSource(url);
			h.attachMedia(video);
			hls = h;
		});
	});

	$effect(() => {
		if (seekTo !== null && video) {
			video.currentTime = seekTo;
			video.play().catch(() => {});
		}
	});

	function tick() {
		currentTime = video.currentTime;
		if (clipEnd !== null && video.currentTime >= clipEnd) {
			if (loopFrom !== null) video.currentTime = loopFrom;
			else video.pause();
		}
	}

	/** Jump to a time; `play` starts playback, otherwise it stays paused there (for scrubbing). */
	export function seek(t: number, play = false) {
		if (!video) return;
		video.currentTime = t;
		currentTime = t;
		if (play) video.play().catch(() => {});
		else video.pause();
	}
	export const pause = () => video?.pause();
	export const play = () => video?.play().catch(() => {});

	onDestroy(() => hls?.destroy());
</script>

<!-- svelte-ignore a11y_media_has_caption -->
<video bind:this={video} bind:paused {controls} playsinline autoplay={live || autoplay} muted={live} ontimeupdate={tick}></video>

<style>
	video { width: 100%; aspect-ratio: 16 / 9; background: #000; border-radius: var(--radius-sm); display: block; }
</style>
