<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onDestroy, onMount } from 'svelte';
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import VideoPlayer from '#lib/components/VideoPlayer.svelte';
	import ClipEditor from '#lib/components/ClipEditor.svelte';
	import GameScore from '#lib/components/GameScore.svelte';
	import ReportDialog from '#lib/components/ReportDialog.svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { time } from '#lib/format.ts';
	import type { Clip, MarkerKind, Stream } from '#lib/types.ts';

	let { data } = $props();
	const v = $derived(data.video);
	let error = $state('');
	let selectedId = $state<string | null>(null);
	const selected = $derived(v.streams.find((s) => s.id === selectedId) ?? v.streams.find((s) => s.status === 'live') ?? v.streams.find((s) => s.status === 'ready') ?? v.streams[0] ?? null);
	// Stay on the stream being watched when it ends, rather than jumping to another.
	$effect(() => {
		if (!selectedId && selected) selectedId = selected.id;
	});
	const myLive = $derived(v.streams.find((s) => s.mine && s.status === 'live') ?? null);
	let currentTime = $state(0);
	let seekTo = $state<number | null>(null);
	let clipEnd = $state<number | null>(null);
	let playing = $state<Clip | null>(null);

	// Going live from this browser (Cloudflare WHIP).
	let camera: MediaStream | null = $state(null);
	let pc: RTCPeerConnection | null = null;
	let preview = $state<HTMLVideoElement>();
	let busy = $state(false);

	const COACH_KINDS: { kind: MarkerKind; label: string }[] = [
		{ kind: 'score', label: tr("Score") }, { kind: 'save', label: tr("Save") }, { kind: 'penalty', label: tr("Penalty") },
		{ kind: 'foul', label: tr("Foul") }, { kind: 'substitution', label: tr("Sub") }, { kind: 'highlight', label: tr("Highlight") }, { kind: 'note', label: tr("Note") }
	];
	let markKind = $state<MarkerKind>('moment');
	let markLabel = $state('');
	let markPlayer = $state('');
	let editing = $state(false);
	let mainPlayer = $state<ReturnType<typeof VideoPlayer>>();
	let posting = $state<string | null>(null);
	let postCaption = $state('');
	let postVisibility = $state<'family' | 'public'>('family');

	const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

	async function run(fn: () => Promise<unknown>) {
		error = '';
		busy = true;
		try {
			await fn();
			await invalidateAll();
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	async function whipPublish(url: string) {
		camera = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: 'environment' }, audio: true });
		if (preview) preview.srcObject = camera;
		pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' });
		for (const track of camera.getTracks()) pc.addTransceiver(track, { direction: 'sendonly' });
		await pc.setLocalDescription(await pc.createOffer());
		await new Promise<void>((done) => {
			if (pc!.iceGatheringState === 'complete') return done();
			pc!.addEventListener('icegatheringstatechange', () => pc!.iceGatheringState === 'complete' && done());
			setTimeout(done, 3000);
		});
		const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/sdp' }, body: pc.localDescription!.sdp });
		if (!res.ok) throw new Error(tr("The stream server said {0}", [res.status]));
		await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
	}

	function stopCamera() {
		pc?.close();
		pc = null;
		camera?.getTracks().forEach((t) => t.stop());
		camera = null;
	}

	const goLive = (simulate = false) =>
		run(async () => {
			const s = await api.post<Stream>(`/events/${v.eventId}/streams`, { simulate });
			selectedId = s.id;
			if (!simulate && s.ingest?.whipUrl) await whipPublish(s.ingest.whipUrl);
		});

	const endLive = (s: Stream) =>
		run(async () => {
			stopCamera();
			await api.del(`/streams/${s.id}`);
		});

	const mark = (s: Stream) =>
		run(async () => {
			await api.post(`/streams/${s.id}/markers`, { atSeconds: currentTime, kind: markKind, label: markLabel || null, playerId: markPlayer || null });
			markLabel = '';
		});
	const unmark = (id: string) => run(() => api.del(`/markers/${id}`));

	function openEditor() {
		mainPlayer?.pause();
		playing = null;
		editing = true;
	}

	async function saveClip(s: Stream, clip: { start: number; end: number; title: string | null }) {
		await api.post(`/streams/${s.id}/clips`, { startSeconds: clip.start, endSeconds: clip.end, title: clip.title });
		editing = false;
		await invalidateAll();
	}
	const post = (c: Clip) =>
		run(async () => {
			await api.post('/posts', { clipId: c.id, caption: postCaption || null, visibility: postVisibility });
			posting = null;
			postCaption = '';
		});

	function jump(at: number) {
		playing = null;
		clipEnd = null;
		seekTo = at;
		setTimeout(() => (seekTo = null), 50);
	}

	// Keep live and processing streams fresh.
	onMount(() => {
		if (page.url.searchParams.get('golive') && v.canGoLive && !myLive && v.provider === 'cloud') goLive();
		const t = setInterval(() => {
			if (v.streams.some((s) => s.status === 'live' || s.status === 'processing' || s.clips.some((c) => c.status === 'pending'))) invalidateAll();
		}, 5000);
		return () => clearInterval(t);
	});
	onDestroy(stopCamera);
</script>

<svelte:head><title>{tr("Game video · {0}", [v.title])}</title></svelte:head>

<div class="stack" style="gap:16px; max-width:900px">
	<a href="/events/{v.eventId}" class="back">← {v.title}</a>
	<div class="page-head"><h1>{tr("Game video")}</h1></div>
	{#if error}<div class="error-box">{error}</div>{/if}

	{#if myLive}
		<section class="card pad stack mine">
			<div class="row between wrap">
				<span class="row"><span class="dot-live"></span> <span class="bold">{tr("You're live")}</span> <span class="small muted">{tr("since {0}", [time(myLive.startedAt)])}</span></span>
				<button class="danger" disabled={busy} onclick={() => endLive(myLive)}>{tr("End stream")}</button>
			</div>
			{#if camera}
				<!-- svelte-ignore a11y_media_has_caption -->
				<video bind:this={preview} autoplay muted playsinline class="preview"></video>
			{:else if myLive.ingest?.rtmpUrl}
				<p class="small">{tr("Waiting for video. Publish from the Somos Sports app, or any RTMP camera app:")}</p>
				<code class="inline" style="word-break:break-all">{myLive.ingest.rtmpUrl}/{myLive.ingest.streamKey}</code>
			{:else if myLive.ingest?.whipUrl}
				<button onclick={() => run(() => whipPublish(myLive.ingest!.whipUrl!))}>{tr("Turn on this device's camera")}</button>
			{:else}
				<p class="small muted">{tr("Streaming a test pattern (development server).")}</p>
			{/if}
		</section>
	{:else if v.canGoLive}
		<section class="card pad stack">
			<h2><Icon name="video" size={20} /> {tr("Go live")}</h2>
			<p class="small muted">{tr("Everyone on the team can watch while you stream, and it's recorded so families who couldn't come can watch later.")}</p>
			<div class="row wrap">
				{#if v.provider === 'cloud'}<button class="primary" disabled={busy} onclick={() => goLive()}>{tr("Go live with this camera")}</button>{/if}
				{#if v.provider === 'local'}
					<button class="primary" disabled={busy} onclick={() => goLive()}>{tr("Go live from a phone")}</button>
					<button disabled={busy} onclick={() => goLive(true)}>{tr("Test pattern (development)")}</button>
				{/if}
			</div>
		</section>
	{:else if v.goLiveReason}
		<p class="small muted">{v.goLiveReason}</p>
	{/if}

	<GameScore eventId={v.eventId} compact />
	{#if v.streams.length}
		{#if v.streams.length > 1}
			<div class="row wrap">
				{#each v.streams as s (s.id)}
					<button class="small" class:primary={selected?.id === s.id} onclick={() => ((selectedId = s.id), (playing = null))}>
						{s.status === 'live' ? '● ' : ''}{s.startedBy ?? tr("Stream")} · {time(s.startedAt)}
					</button>
				{/each}
			</div>
		{/if}
		{#if selected}
			<section class="card pad stack">
				{#if playing?.playbackUrl}
					<div class="row between"><span class="bold">{tr("Clip: {0}", [playing.title ?? fmt(playing.startSeconds)])}</span><button class="small ghost" onclick={() => (playing = null)}>{tr("Back to full game")}</button></div>
					<VideoPlayer src={playing.playbackUrl} autoplay />
				{:else if selected.playbackUrl}
					<VideoPlayer bind:this={mainPlayer} src={selected.playbackUrl} live={selected.status === 'live'} bind:currentTime {seekTo} {clipEnd} />
				{:else if selected.status === 'processing'}
					<div class="empty">{tr("The recording is being processed. It'll be ready in a few minutes.")}</div>
				{:else}
					<div class="empty">{tr("Waiting for video…")}</div>
				{/if}
				<div class="row between wrap">
					<p class="small muted">{selected.status === 'live' ? tr("Live") : selected.status === 'ready' ? `Recorded by ${selected.startedBy ?? tr("a parent")} · ${fmt(selected.durationSeconds ?? 0)}` : selected.status} · {time(selected.startedAt)}</p>
					{#if !selected.mine && (selected.status === 'live' || selected.status === 'ready')}<ReportDialog targetKind="stream" targetId={selected.id} name={selected.status === 'live' ? tr('this live stream') : tr('this game video')} />{/if}
				</div>
			</section>

			{#if selected.status === 'ready'}
				<section class="card pad stack">
					<h2><Icon name="flag" size={20} /> {tr("Moments")}</h2>
					{#each selected.markers as m (m.id)}
						<div class="row marker">
							<button class="small ghost time" onclick={() => jump(Math.max(0, m.atSeconds - 5))}>{fmt(m.atSeconds)}</button>
							<span class="badge {m.visibility === 'family' ? 'brand' : 'accent'}">{m.kind === 'moment' ? tr("Family") : m.kind}</span>
							<span class="grow">{m.label ?? ''}{m.playerName ? ` · ${m.playerName}` : ''}<span class="small faint"> · {m.createdBy}</span></span>
							{#if m.mine || (v.canTag && m.visibility === 'team')}<button class="small ghost" aria-label={tr("Remove")} onclick={() => unmark(m.id)}>×</button>{/if}
						</div>
					{:else}
						<p class="small muted">{tr("No moments marked yet.")}</p>
					{/each}
					<div class="row wrap addmark">
						<span class="small bold">{tr("At {0}:", [fmt(currentTime)])}</span>
						<select bind:value={markKind} style="width:auto">
							<option value="moment">{tr("My family's moment")}</option>
							{#if v.canTag}{#each COACH_KINDS as k}<option value={k.kind}>{tr("{0} (team)", [k.label])}</option>{/each}{/if}
						</select>
						<select bind:value={markPlayer} style="width:auto">
							<option value="">{tr("No player")}</option>
							{#each v.players.filter((p) => v.canTag || p.mine) as p (p.id)}<option value={p.id}>{p.firstName}</option>{/each}
						</select>
						<input bind:value={markLabel} placeholder={tr("What happened?")} style="max-width:220px" />
						<button class="small" disabled={busy} onclick={() => mark(selected)}>{tr("Mark")}</button>
					</div>
					<p class="small faint">{tr("Team tags are from coaches and everyone sees them. Your family's moments are only for your family.")}</p>
				</section>

				<section class="card pad stack">
					<div class="row between wrap">
						<h2><Icon name="scissors" size={20} /> {tr("Clips")}</h2>
						{#if selected.playbackUrl}<button class="primary" onclick={openEditor}><Icon name="scissors" size={16} /> {tr("Make a clip")}</button>{/if}
					</div>
					{#each selected.clips as c (c.id)}
						<div class="stack clip">
							<div class="row wrap">
								<span class="grow"><span class="bold">{c.title ?? tr("Clip")}</span> <span class="small muted">{fmt(c.startSeconds)}–{fmt(c.endSeconds)} · {c.createdBy}</span></span>
								{#if c.status === 'pending'}<span class="badge warn">{tr("Cutting…")}</span>{/if}
								{#if c.status === 'failed'}<span class="badge danger">{tr("Failed")}</span>{/if}
								{#if c.status === 'ready'}
									<button class="small" onclick={() => (playing = c)}>{tr("Play")}</button>
									<a class="btn small" href={c.downloadUrl} download><Icon name="download" size={14} /> {tr("Download")}</a>
									<button class="small" onclick={() => (posting = posting === c.id ? null : c.id)}>{tr("Post")}</button>
								{/if}
							</div>
							{#if posting === c.id}
								<div class="row wrap">
									<input bind:value={postCaption} placeholder={tr("Caption")} style="max-width:260px" />
									<select bind:value={postVisibility} style="width:auto"><option value="family">{tr("Family only")}</option><option value="public">{tr("Public")}</option></select>
									<button class="small primary" onclick={() => post(c)}>{tr("Post to my profile")}</button>
								</div>
							{/if}
						</div>
					{:else}
						<p class="small muted">{tr("Make a clip of a great play to save to your phone or post to your profile.")}</p>
					{/each}
				</section>
				{#if editing && selected.playbackUrl}
					<ClipEditor
						src={selected.playbackUrl}
						duration={selected.durationSeconds ?? 0}
						markers={selected.markers}
						startAt={currentTime}
						onCancel={() => (editing = false)}
						onSave={(c) => saveClip(selected, c)}
					/>
				{/if}
			{/if}
		{/if}
	{:else if !v.canGoLive}
		<div class="card empty">{tr("No one has streamed this game.")}</div>
	{/if}
</div>

<style>
	.mine { border: 2px solid #e11d48; }
	.preview { width: 100%; max-width: 420px; border-radius: var(--radius-sm); background: #000; }
	.dot-live { width: 10px; height: 10px; border-radius: 50%; background: #e11d48; display: inline-block; animation: pulse 1.4s infinite; }
	@keyframes pulse { 50% { opacity: .3; } }
	.marker { border-bottom: 1px solid var(--border); padding: 4px 0; }
	.time { font-variant-numeric: tabular-nums; min-width: 56px; }
	.addmark { border-top: 1px solid var(--border); padding-top: 10px; }
	.clip { border-top: 1px solid var(--border); padding-top: 8px; }
</style>
