/**
 * Where game video goes.
 *
 *  - Production ("cloud"): phones publish to Cloudflare Stream (RTMPS from the
 *    apps, WHIP/WebRTC from browsers). Cloudflare serves the live HLS and
 *    records it. When the game ends we copy the recording to Bunny Stream for
 *    long-term playback and delete it from Cloudflare. Clips are cut with
 *    ffmpeg from the recording and uploaded to Bunny too.
 *      CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_STREAM_TOKEN, CLOUDFLARE_STREAM_CUSTOMER_CODE
 *      BUNNY_STREAM_LIBRARY_ID, BUNNY_STREAM_API_KEY, BUNNY_STREAM_CDN_HOST
 *    (Railway also needs ffmpeg: RAILPACK_DEPLOY_APT_PACKAGES=ffmpeg.)
 *
 *  - Development ("local"): ffmpeg on this machine is the media server. It
 *    listens for one RTMP publisher per stream (the apps on a real phone or the
 *    Android emulator), or plays a test pattern when there is no camera, and
 *    writes live HLS plus an MP4 recording under data/media.
 *
 * With neither, streaming is off and the apps say so.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, statSync, createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';

export interface LiveSession {
	ref: string;
	rtmpUrl: string | null;
	streamKey: string | null;
	whipUrl: string | null;
	livePlaybackUrl: string | null;
}

export interface Recording {
	/** An MP4 we can read with ffmpeg and copy to long-term storage. */
	mp4Url: string;
	durationSeconds: number;
}

export interface Stored {
	archiveRef: string;
	playbackUrl: string;
	downloadUrl: string;
}

const env = (k: string) => process.env[k]?.trim() || '';
export const MEDIA_DIR = resolve(env('SOMOSSPORTS_MEDIA_DIR') || join(process.env.SOMOSSPORTS_PGLITE ? resolve(process.env.SOMOSSPORTS_PGLITE, '..') : 'data', 'media'));

let ffmpegChecked: boolean | null = null;
export function hasFfmpeg() {
	if (ffmpegChecked === null) ffmpegChecked = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
	return ffmpegChecked;
}

const cloudConfigured = () =>
	!!(env('CLOUDFLARE_ACCOUNT_ID') && env('CLOUDFLARE_STREAM_TOKEN') && env('CLOUDFLARE_STREAM_CUSTOMER_CODE') && env('BUNNY_STREAM_LIBRARY_ID') && env('BUNNY_STREAM_API_KEY') && env('BUNNY_STREAM_CDN_HOST'));

/** Which provider this server uses, or null when streaming isn't set up. */
export function mediaMode(): 'cloud' | 'local' | null {
	if (cloudConfigured()) return 'cloud';
	if (process.env.NODE_ENV !== 'production' && hasFfmpeg()) return 'local';
	return null;
}

export function mediaUnavailableReason() {
	return process.env.NODE_ENV === 'production'
		? 'Live video isn’t set up on this server yet (Cloudflare Stream and Bunny Stream keys are missing).'
		: 'Live video needs ffmpeg on the computer running the server (brew install ffmpeg), or Cloudflare and Bunny keys.';
}

// ---------- Signed media URLs (local mode) ----------

// Kept on globalThis so a dev-server module reload doesn't invalidate URLs or lose running ffmpeg processes.
const shared = globalThis as typeof globalThis & { __tlMedia?: { secret: string; local: Map<string, { proc: ChildProcess; port: number | null }>; nextPort: number } };
const media = (shared.__tlMedia ??= { secret: randomBytes(32).toString('hex'), local: new Map(), nextPort: 19350 });
const SECRET = env('MEDIA_SIGNING_SECRET') || media.secret;

/** A token that lets a player app fetch /media/<streamId>/… for a few hours without a session. */
export function mediaToken(scope: string, ttlSeconds = 6 * 3600) {
	// Rounded up to the hour, so the same URL comes back on every refresh and players don't restart.
	const exp = Math.ceil((Date.now() / 1000 + ttlSeconds) / 3600) * 3600;
	const sig = createHmac('sha256', SECRET).update(`${scope}.${exp}`).digest('base64url').slice(0, 32);
	return `${exp}.${sig}`;
}

export function checkMediaToken(scope: string, token: string | null) {
	if (!token) return false;
	const [exp, sig] = token.split('.');
	if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
	return createHmac('sha256', SECRET).update(`${scope}.${exp}`).digest('base64url').slice(0, 32) === sig;
}

// ---------- Local (ffmpeg) ----------

const local = media.local;

function lanAddress() {
	for (const list of Object.values(networkInterfaces()))
		for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
	return '127.0.0.1';
}

function localDir(ref: string) {
	const dir = join(MEDIA_DIR, ref);
	mkdirSync(dir, { recursive: true });
	return dir;
}

function teeOutputs(dir: string, audio = '0:a?') {
	return [
		'-f',
		'tee',
		'-map',
		'0:v',
		'-map',
		audio,
		`[f=hls:hls_time=2:hls_list_size=0:hls_flags=independent_segments]${join(dir, 'live.m3u8')}|[f=mp4:movflags=+faststart]${join(dir, 'recording.mp4')}`
	];
}

async function localStart(ref: string, opts: { simulate: boolean }): Promise<LiveSession> {
	const dir = localDir(ref);
	const key = randomBytes(8).toString('hex');
	let args: string[];
	let port: number | null = null;
	if (opts.simulate) {
		// A moving test pattern with a tone, so the flow works without a camera.
		args = [
			'-hide_banner', '-loglevel', 'error', '-re',
			'-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30',
			'-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
			'-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-g', '60', '-pix_fmt', 'yuv420p',
			'-c:a', 'aac', '-b:a', '96k',
			...teeOutputs(dir, '1:a')
		];
	} else {
		port = media.nextPort++;
		args = ['-hide_banner', '-loglevel', 'error', '-listen', '1', '-i', `rtmp://0.0.0.0:${port}/live/${key}`, '-c', 'copy', ...teeOutputs(dir)];
	}
	const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
	proc.stderr?.on('data', (d) => console.error(`[media ${ref}]`, String(d).trim()));
	proc.on('exit', () => local.delete(ref));
	local.set(ref, { proc, port });
	return {
		ref,
		rtmpUrl: port ? `rtmp://${lanAddress()}:${port}/live` : null,
		streamKey: port ? key : null,
		whipUrl: null,
		livePlaybackUrl: `/media/${ref}/live.m3u8`
	};
}

async function localEnd(ref: string) {
	const p = local.get(ref);
	if (!p) return;
	// "q" on stdin lets ffmpeg finish the MP4 properly.
	p.proc.stdin?.write('q');
	await new Promise<void>((done) => {
		const t = setTimeout(() => (p.proc.kill('SIGINT'), done()), 8000);
		p.proc.on('exit', () => (clearTimeout(t), done()));
	});
}

function probeDuration(file: string) {
	const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
	return Number(r.stdout.trim()) || 0;
}

/**
 * If ffmpeg stopped without finishing the MP4 (a crash or a server restart),
 * the HLS segments still hold the whole game: stitch them into recording.mp4.
 */
function rebuildFromHls(dir: string, out: string) {
	const playlist = join(dir, 'live.m3u8');
	if (!existsSync(playlist)) return 0;
	const text = readFileSync(playlist, 'utf8');
	if (!text.includes('#EXTINF')) return 0;
	if (!text.includes('#EXT-X-ENDLIST')) writeFileSync(playlist, `${text.trimEnd()}\n#EXT-X-ENDLIST\n`);
	const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', playlist, '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', out], { encoding: 'utf8' });
	if (r.status !== 0) {
		console.error('[media] rebuilding recording failed', r.stderr.trim().slice(0, 300));
		return 0;
	}
	return probeDuration(out);
}

// ---------- Cloudflare Stream ----------

async function cf<T>(method: string, path: string, body?: unknown): Promise<T> {
	const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env('CLOUDFLARE_ACCOUNT_ID')}/stream${path}`, {
		method,
		headers: { authorization: `Bearer ${env('CLOUDFLARE_STREAM_TOKEN')}`, 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const json = (await res.json().catch(() => ({}))) as { success?: boolean; result?: T; errors?: { message: string }[] };
	if (!res.ok || json.success === false) throw new Error(`Cloudflare Stream ${method} ${path}: ${json.errors?.map((e) => e.message).join('; ') || res.status}`);
	return json.result as T;
}

const cfHls = (uid: string) => `https://customer-${env('CLOUDFLARE_STREAM_CUSTOMER_CODE')}.cloudflarestream.com/${uid}/manifest/video.m3u8`;

async function cloudStart(streamId: string): Promise<LiveSession> {
	const live = await cf<{ uid: string; rtmps: { url: string; streamKey: string }; webRTC?: { url: string } }>('POST', '/live_inputs', {
		meta: { name: `somossports ${streamId}` },
		recording: { mode: 'automatic', timeoutSeconds: 60 }
	});
	return { ref: live.uid, rtmpUrl: live.rtmps.url, streamKey: live.rtmps.streamKey, whipUrl: live.webRTC?.url ?? null, livePlaybackUrl: cfHls(live.uid) };
}

/** The finished recording of a live input, once Cloudflare has it ready, with an MP4 download. */
async function cloudRecording(liveRef: string): Promise<Recording | null> {
	const videos = await cf<{ uid: string; duration: number; readyToStream: boolean; status: { state: string } }[]>('GET', `/live_inputs/${liveRef}/videos`);
	if (!videos.length || videos.some((v) => v.status.state === 'live-inprogress')) return null;
	const v = videos.filter((x) => x.readyToStream).sort((a, b) => b.duration - a.duration)[0];
	if (!v) return null;
	const dl = await cf<{ default: { status: string; url: string } }>('POST', `/${v.uid}/downloads`);
	if (dl.default.status !== 'ready') return null;
	return { mp4Url: dl.default.url, durationSeconds: v.duration };
}

async function cloudCleanup(liveRef: string) {
	const videos = await cf<{ uid: string }[]>('GET', `/live_inputs/${liveRef}/videos`).catch(() => []);
	for (const v of videos) await cf('DELETE', `/${v.uid}`).catch(() => {});
	await cf('DELETE', `/live_inputs/${liveRef}`).catch(() => {});
}

// ---------- Bunny Stream ----------

async function bunny<T>(method: string, path: string, body?: BodyInit, json = true): Promise<T> {
	const res = await fetch(`https://video.bunnycdn.com/library/${env('BUNNY_STREAM_LIBRARY_ID')}${path}`, {
		method,
		headers: { AccessKey: env('BUNNY_STREAM_API_KEY'), ...(json ? { 'content-type': 'application/json' } : { 'content-type': 'application/octet-stream' }) },
		body,
		...(body && !json ? { duplex: 'half' } : {})
	} as RequestInit);
	if (!res.ok) throw new Error(`Bunny Stream ${method} ${path}: ${res.status} ${await res.text().catch(() => '')}`);
	return (await res.json().catch(() => ({}))) as T;
}

const bunnyUrls = (guid: string) => ({
	playbackUrl: `https://${env('BUNNY_STREAM_CDN_HOST')}/${guid}/playlist.m3u8`,
	// Needs "MP4 fallback" turned on for the library.
	downloadUrl: `https://${env('BUNNY_STREAM_CDN_HOST')}/${guid}/play_720p.mp4`
});

/** Copy a video (an MP4 URL or a local file) into Bunny. */
async function toBunny(title: string, source: string): Promise<Stored> {
	const video = await bunny<{ guid: string }>('POST', '/videos', JSON.stringify({ title }));
	const body = source.startsWith('http')
		? ((await fetch(source)).body as unknown as BodyInit)
		: (Readable.toWeb(createReadStream(source)) as unknown as BodyInit);
	await bunny('PUT', `/videos/${video.guid}`, body, false);
	return { archiveRef: video.guid, ...bunnyUrls(video.guid) };
}

/** Bunny has finished encoding the video. */
export async function bunnyReady(guid: string) {
	const v = await bunny<{ status: number }>('GET', `/videos/${guid}`);
	return v.status === 4;
}

// ---------- The provider API used by streams.ts ----------

export async function startLive(streamId: string, opts: { simulate?: boolean } = {}): Promise<LiveSession & { provider: 'cloud' | 'local' }> {
	const mode = mediaMode();
	if (!mode) throw new Error(mediaUnavailableReason());
	if (mode === 'cloud') return { ...(await cloudStart(streamId)), provider: 'cloud' };
	return { ...(await localStart(streamId, { simulate: !!opts.simulate })), provider: 'local' };
}

export async function endLive(provider: string, ref: string) {
	if (provider === 'local') await localEnd(ref);
	// Cloudflare finishes the recording on its own once the publisher disconnects.
}

/** Is this local stream's ffmpeg still running (a publisher connected or waiting)? */
export const localRunning = (ref: string) => local.has(ref);

export async function recording(provider: string, ref: string): Promise<Recording | null> {
	if (provider === 'local') {
		if (local.has(ref)) return null;
		const dir = join(MEDIA_DIR, ref);
		const file = join(dir, 'recording.mp4');
		let duration = existsSync(file) && statSync(file).size > 1000 ? probeDuration(file) : 0;
		if (!duration) duration = rebuildFromHls(dir, file);
		return duration ? { mp4Url: file, durationSeconds: duration } : null;
	}
	return cloudRecording(ref);
}

/** Move a finished recording to long-term playback. */
export async function archive(provider: string, ref: string, rec: Recording, title: string): Promise<Stored> {
	if (provider === 'local') {
		return { archiveRef: ref, playbackUrl: `/media/${ref}/recording.mp4`, downloadUrl: `/media/${ref}/recording.mp4` };
	}
	const stored = await toBunny(title, rec.mp4Url);
	return stored;
}

export async function cleanupLive(provider: string, ref: string) {
	if (provider === 'cloud') await cloudCleanup(ref);
}

/** Cut a clip out of a recording (stream copy, so it's fast) and store it. */
export async function cutClip(provider: string, source: string, clipId: string, start: number, end: number, title: string): Promise<Stored> {
	if (!hasFfmpeg()) throw new Error('Clips need ffmpeg on the server');
	const dir = join(MEDIA_DIR, 'clips');
	mkdirSync(dir, { recursive: true });
	const out = join(dir, `${clipId}.mp4`);
	const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(start), '-to', String(end), '-i', source, '-c', 'copy', '-movflags', '+faststart', out], { encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr.trim().slice(0, 300)}`);
	if (provider === 'local') return { archiveRef: clipId, playbackUrl: `/media/clips/${clipId}.mp4`, downloadUrl: `/media/clips/${clipId}.mp4` };
	const stored = await toBunny(title, out);
	rmSync(out, { force: true });
	return stored;
}

export function localFile(path: string) {
	const full = resolve(MEDIA_DIR, path);
	if (!full.startsWith(MEDIA_DIR + '/') || !existsSync(full)) return null;
	return full;
}
