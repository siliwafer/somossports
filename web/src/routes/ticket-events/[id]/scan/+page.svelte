<script lang="ts">
	import { tr } from '#lib/i18n/index.svelte.ts';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { api, errorText } from '#lib/client/api.ts';
	import { dateTime, time } from '#lib/format.ts';
	import type { ScanLogEntry, ScanMode, ScanResult } from '#lib/types.ts';

	let { data } = $props();
	const ev = $derived(data.event);
	let log = $state<{ sold: number; checkedIn: number; scans: ScanLogEntry[] }>(untrack(() => data.log));
	let gate = $state('');
	let mode = $state<ScanMode>('entry');
	let typed = $state('');
	let result = $state<ScanResult | null>(null);
	let error = $state('');
	let busy = $state(false);
	let video = $state<HTMLVideoElement>();
	let camera = $state<'off' | 'on' | 'unsupported' | 'denied'>('off');
	let stream: MediaStream | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let last = { code: '', at: 0 };
	// Web NFC (Chrome on Android only): reads wristbands and cards with the code in an NDEF record.
	// It can't read a phone's ticket; the Somos Sports apps do that.
	let nfc = $state<'none' | 'ready' | 'on' | 'denied'>('none');
	let nfcStop: AbortController | null = null;

	function setMode(m: ScanMode) {
		mode = m;
		result = null;
		last = { code: '', at: 0 };
		refreshLog();
	}
	const OUTCOME: Record<string, string> = { wrong_kind: 'Wrong entrance', admitted: 'Admitted', already_used: 'Already used', wrong_event: 'Wrong event', void: 'Not valid', event_cancelled: 'Event cancelled', not_found: 'Not a ticket', undone: 'Undone' };

	onMount(() => {
		if ('NDEFReader' in window) nfc = 'ready';
		try {
			gate = localStorage.getItem('tl.gate') ?? '';
			mode = localStorage.getItem('tl.scanMode') === 'parking' ? 'parking' : 'entry';
			if (mode === 'parking') refreshLog();
		} catch {
			/* private mode */
		}
	});
	onDestroy(() => (stop(), nfcStop?.abort()));
	$effect(() => {
		try {
			localStorage.setItem('tl.gate', gate);
			localStorage.setItem('tl.scanMode', mode);
		} catch {
			/* private mode */
		}
	});

	async function scan(code: string) {
		code = code.trim();
		if (!code || busy) return;
		// The camera sees the same code many times a second: ignore repeats for a moment.
		if (code === last.code && Date.now() - last.at < 4000) return;
		last = { code, at: Date.now() };
		busy = true;
		error = '';
		try {
			result = await api.post<ScanResult>(`/ticket-events/${ev.id}/scan`, { code, gate: gate || undefined, mode });
			log = { ...log, sold: result.sold, checkedIn: result.checkedIn };
			navigator.vibrate?.(result.ok ? 80 : [60, 60, 60]);
			refreshLog();
			if (timer) clearTimeout(timer);
			timer = setTimeout(() => (result = null), result.ok ? 2500 : 6000);
		} catch (e) {
			error = errorText(e);
		} finally {
			busy = false;
		}
	}

	async function refreshLog() {
		log = await api.get<typeof log>(`/ticket-events/${ev.id}/scans?mode=${mode}`).catch(() => log);
	}

	async function undo(itemId: string) {
		try {
			await api.del(`/ticket-events/${ev.id}/checkins/${itemId}`);
			result = null;
			await refreshLog();
		} catch (e) {
			error = errorText(e);
		}
	}

	type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
	async function start() {
		const BD = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
		if (!BD || !navigator.mediaDevices?.getUserMedia) return (camera = 'unsupported');
		try {
			stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
		} catch {
			return (camera = 'denied');
		}
		camera = 'on';
		await Promise.resolve();
		video!.srcObject = stream;
		await video!.play();
		const detector = new BD({ formats: ['qr_code'] });
		const tick = async () => {
			if (camera !== 'on' || !video) return;
			try {
				const found = await detector.detect(video);
				if (found[0]?.rawValue) await scan(found[0].rawValue);
			} catch {
				/* a frame that couldn't be read */
			}
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	}
	type NdefRecord = { recordType: string; mediaType?: string; encoding?: string; data?: DataView };
	type NdefReader = EventTarget & { scan: (o: { signal: AbortSignal }) => Promise<void> };
	/** The first record we can read as text: a text record, a URL, or a text/* MIME record. */
	function recordText(records: NdefRecord[]) {
		for (const r of records) {
			if (!r.data) continue;
			if (r.recordType === 'text') return new TextDecoder(r.encoding || 'utf-8').decode(r.data);
			if (r.recordType === 'url' || r.recordType === 'absolute-url' || (r.recordType === 'mime' && r.mediaType?.startsWith('text/'))) return new TextDecoder().decode(r.data);
		}
		return '';
	}
	async function startNfc() {
		const Reader = (globalThis as unknown as { NDEFReader?: new () => NdefReader }).NDEFReader;
		if (!Reader) return;
		nfcStop = new AbortController();
		const reader = new Reader();
		try {
			await reader.scan({ signal: nfcStop.signal });
		} catch {
			return (nfc = 'denied');
		}
		nfc = 'on';
		reader.addEventListener('reading', (e) => {
			const text = recordText((e as unknown as { message: { records: NdefRecord[] } }).message.records);
			if (text) scan(text);
			else error = tr('Couldn’t read that. Hold it still and try again.');
		});
	}
	function stopNfc() {
		nfcStop?.abort();
		nfcStop = null;
		nfc = 'ready';
	}
	function stop() {
		stream?.getTracks().forEach((t) => t.stop());
		stream = null;
		if (camera === 'on') camera = 'off';
	}
</script>

<svelte:head><title>{tr('Scan tickets · {0}', [ev.title])}</title></svelte:head>

<div class="stack" style="gap:14px">
	<a href="/ticket-events/{ev.id}" class="back">← {ev.title}</a>
	<div class="row between wrap">
		<div>
			<h1>{tr('Scan tickets')}</h1>
			<p class="muted">{dateTime(ev.startsAt)} · {ev.venueName}</p>
		</div>
		<div class="count"><span class="n">{log.checkedIn.toLocaleString()}</span><span class="small muted">{mode === 'parking' ? tr('of {0} cars in', [log.sold.toLocaleString()]) : tr('of {0} in', [log.sold.toLocaleString()])}</span></div>
	</div>

	<div class="seg" role="radiogroup" aria-label={tr('What you’re scanning')}>
		<button class:on={mode === 'entry'} role="radio" aria-checked={mode === 'entry'} onclick={() => setMode('entry')}>{tr('Entry')}</button>
		<button class:on={mode === 'parking'} role="radio" aria-checked={mode === 'parking'} onclick={() => setMode('parking')}>{tr('Parking')}</button>
	</div>

	<label class="field gate">{tr('Gate (optional)')} <input bind:value={gate} maxlength="40" placeholder={tr('e.g. North gate')} /></label>

	{#if result}
		<button class="result {result.ok ? 'ok' : 'no'}" onclick={() => (result = null)} aria-live="assertive">
			<span class="big">{tr(OUTCOME[result.result])}</span>
			<span class="why">{result.message}</span>
			{#if result.ticket}
				<span class="seat">{result.ticket.label}{result.ticket.accessible ? ` · ${tr('Wheelchair space')}` : ''}</span>
				<span class="small">{result.ticket.tierName}{result.ticket.holder ? ` · ${result.ticket.holder}` : ''} · {result.ticket.short}</span>
			{/if}
			{#if result.checkedInAt}<span class="small">{tr('Checked in at {0}', [time(result.checkedInAt)])}</span>{/if}
		</button>
	{/if}
	{#if error}<div class="error-box">{error}</div>{/if}

	<div class="card pad stack">
		{#if camera === 'on'}
			<!-- svelte-ignore a11y_media_has_caption -->
			<video bind:this={video} playsinline muted class="cam"></video>
			<button class="small" onclick={stop}>{tr('Stop camera')}</button>
		{:else}
			<button class="primary" onclick={start}>{tr('Scan with the camera')}</button>
			{#if camera === 'unsupported'}<p class="small muted">{tr('This browser can’t read QR codes. Use the Somos Sports app, or type the code under the QR code.')}</p>{/if}
			{#if camera === 'denied'}<p class="small muted">{tr('Allow the camera for this site to scan, or type the code under the QR code.')}</p>{/if}
		{/if}
		{#if nfc === 'on'}
			<p class="small">{tr('Tap: hold an NFC wristband or card to the back of this phone.')}</p>
			<button class="small" onclick={stopNfc}>{tr('Stop reading NFC')}</button>
		{:else if nfc !== 'none'}
			<button class="small" onclick={startNfc}>{tr('Read NFC wristbands')}</button>
			{#if nfc === 'denied'}<p class="small muted">{tr('Allow NFC for this site to read wristbands.')}</p>{/if}
		{/if}
		<form class="row" onsubmit={(e) => (e.preventDefault(), scan(typed).then(() => (typed = '')))}>
			<input bind:value={typed} placeholder={tr('Code under the QR code, e.g. 4AFEAB90')} autocomplete="off" autocapitalize="characters" aria-label={tr('Ticket code')} />
			<button class="small" disabled={busy || !typed.trim()}>{tr('Check in')}</button>
		</form>
	</div>

	<section class="card pad stack">
		<h2>{tr('Recent scans')}</h2>
		{#each log.scans as s (s.id)}
			<div class="row wrap scanrow">
				<span class="badge {s.result === 'admitted' ? 'ok' : s.result === 'undone' ? '' : 'warn'}">{tr(OUTCOME[s.result] ?? s.result)}</span>
				<span class="grow">{s.label ?? '—'}{s.holder ? ` · ${s.holder}` : ''}</span>
				<span class="small muted">{time(s.at)}{s.gate ? ` · ${s.gate}` : ''}{s.by ? ` · ${s.by}` : ''}</span>
			</div>
		{:else}
			<p class="small muted">{tr('No scans yet.')}</p>
		{/each}
		{#if result?.ok && result.ticket}<button class="small ghost" onclick={() => undo(result!.ticket!.id)}>{tr('Undo the last check-in')}</button>{/if}
	</section>
</div>

<style>
	.seg { display: inline-flex; border: 1px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; align-self: flex-start; }
	.seg button { border: 0; border-radius: 0; background: var(--surface); padding: 10px 22px; font-weight: 700; }
	.seg button.on { background: var(--accent); color: #fff; }
	.count { display: flex; flex-direction: column; align-items: flex-end; }
	.count .n { font-family: var(--display); font-size: 2.4rem; font-weight: 800; line-height: 1; }
	.gate { max-width: 320px; }
	.result { display: flex; flex-direction: column; gap: 6px; text-align: left; padding: 22px; border-radius: 14px; border: 0; color: #fff; cursor: pointer; }
	.result.ok { background: #138a4a; }
	.result.no { background: #c0322b; }
	.result .big { font-family: var(--display); font-size: 2.4rem; font-weight: 800; text-transform: uppercase; line-height: 1; }
	.result .why { font-size: 1.05rem; }
	.result .seat { font-size: 1.3rem; font-weight: 700; }
	.cam { width: 100%; max-height: 50vh; border-radius: 10px; background: #000; object-fit: cover; }
	.scanrow { gap: 8px; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
</style>
