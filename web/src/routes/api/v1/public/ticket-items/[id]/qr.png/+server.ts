import type { RequestHandler } from './$types';
import { buyerItem } from '#lib/server/tickets.ts';
import { qrPng } from '#lib/server/ticketmail.ts';
import { ApiError } from '#lib/server/errors.ts';

/** A ticket's QR code as PNG (for the tickets email). ?key= from the email, or signed in as the buyer. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	try {
		const { ticket } = await buyerItem(locals.user ?? null, params.id, url.searchParams.get('key'));
		return new Response(new Uint8Array(await qrPng(ticket.qr)), { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' } });
	} catch (e) {
		if (e instanceof ApiError) return new Response('Not found', { status: 404 });
		throw e;
	}
};
