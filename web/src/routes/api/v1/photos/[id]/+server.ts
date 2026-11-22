import type { RequestHandler } from './$types';
import { photoBytes } from '#lib/server/profiles.ts';

/** A player's photo. Only reachable with the signed URL handed to people allowed to see it. */
export const GET: RequestHandler = async ({ params, url }) => {
	const photo = await photoBytes(params.id, url.searchParams.get('t'));
	if (!photo) return new Response('Not found', { status: 404 });
	return new Response(new Uint8Array(photo.bytes), { headers: { 'content-type': photo.type, 'cache-control': 'private, max-age=86400' } });
};
