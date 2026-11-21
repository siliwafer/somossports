import { createReadStream, readFileSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import type { RequestHandler } from './$types';
import { checkMediaToken, localFile } from '#lib/server/media.ts';
import { mediaScopeFor } from '#lib/server/streams.ts';

const TYPES: Record<string, string> = { m3u8: 'application/vnd.apple.mpegurl', ts: 'video/mp2t', mp4: 'video/mp4', m4s: 'video/iso.segment' };

/**
 * Local development media (live HLS, recordings, clips) written by ffmpeg.
 * Each request carries the token from its playback URL; playlists are
 * rewritten so their segments carry it too. Supports range requests for MP4.
 */
export const GET: RequestHandler = async ({ params, url, request }) => {
	const path = params.path;
	const token = url.searchParams.get('t');
	const scope = await mediaScopeFor(path);
	if (!scope || !checkMediaToken(scope, token)) return new Response('Forbidden', { status: 403 });
	const file = localFile(path);
	if (!file) return new Response('Not found', { status: 404 });
	const ext = path.split('.').pop() ?? '';
	const type = TYPES[ext] ?? 'application/octet-stream';
	if (ext === 'm3u8') {
		const body = readFileSync(file, 'utf8').replace(/^(?!#)(\S+)$/gm, (line) => `${line}${line.includes('?') ? '&' : '?'}t=${token}`);
		return new Response(body, { headers: { 'content-type': type, 'cache-control': 'no-cache' } });
	}
	const size = statSync(file).size;
	const range = request.headers.get('range')?.match(/bytes=(\d*)-(\d*)/);
	if (range) {
		const start = range[1] ? Number(range[1]) : 0;
		const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
		return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
			status: 206,
			headers: { 'content-type': type, 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes' }
		});
	}
	return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, { headers: { 'content-type': type, 'content-length': String(size), 'accept-ranges': 'bytes' } });
};
