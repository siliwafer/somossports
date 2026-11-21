import { createReadStream, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { api } from '#lib/server/api.ts';
import { clipFile } from '#lib/server/streams.ts';
import { localFile } from '#lib/server/media.ts';

/** The clip as an MP4 attachment (redirects to the CDN copy in production). */
export const GET = api(async ({ user, params }) => {
	const { url, name } = await clipFile(user, params.id!);
	const disposition = `attachment; filename="${name}"`;
	if (url.startsWith('/media/')) {
		const file = localFile(url.slice('/media/'.length));
		if (!file) return new Response('Not found', { status: 404 });
		return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
			headers: { 'content-type': 'video/mp4', 'content-length': String(statSync(file).size), 'content-disposition': disposition }
		});
	}
	return new Response(null, { status: 302, headers: { location: url } });
});
