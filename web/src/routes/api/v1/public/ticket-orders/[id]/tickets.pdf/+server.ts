import type { RequestHandler } from './$types';
import { buyerOrderTickets } from '#lib/server/tickets.ts';
import { ticketsPdf } from '#lib/server/ticketmail.ts';
import { ApiError } from '#lib/server/errors.ts';

/** All of an order's tickets as a PDF. ?key= from the email or order page, or signed in as the buyer. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	try {
		const order = await buyerOrderTickets(locals.user ?? null, params.id, url.searchParams.get('key'));
		return new Response(new Uint8Array(await ticketsPdf(order)), {
			headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="tickets.pdf"`, 'cache-control': 'private, no-store' }
		});
	} catch (e) {
		if (e instanceof ApiError) return new Response('Not found', { status: 404 });
		throw e;
	}
};
