import type { RequestHandler } from './$types';
import { api } from '#lib/server/api.ts';
import { setVenueImage, venueImage, MAX_IMAGE_BYTES } from '#lib/server/venues.ts';

/** The chart image. Public: buyers see it when they pick seats. The URL carries ?v= so it can be cached. */
export const GET: RequestHandler = async ({ params }) => {
	const img = await venueImage(params.id);
	if (!img) return new Response('Not found', { status: 404 });
	return new Response(new Uint8Array(img.bytes), { headers: { 'content-type': img.type, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
};
/** PUT { image: base64 JPEG/PNG (4 MB at most) }. DELETE removes it; sections and seats stay. */
export const PUT = api(({ user, params, body }) => setVenueImage(user, params.id!, body.image), { maxBody: Math.ceil(MAX_IMAGE_BYTES * 1.4) + 1024 });
export const DELETE = api(({ user, params }) => setVenueImage(user, params.id!, null));
