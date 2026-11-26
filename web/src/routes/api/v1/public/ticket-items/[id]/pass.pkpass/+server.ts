import type { RequestHandler } from './$types';
import { buyerItem } from '#lib/server/tickets.ts';
import { applePass, appleWalletReady } from '#lib/server/wallets.ts';
import { ApiError } from '#lib/server/errors.ts';

/** A ticket's Apple Wallet pass. ?key= from the email or order page, or signed in as the buyer. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	if (!appleWalletReady()) return new Response('Apple Wallet isn’t set up on this server', { status: 404 });
	try {
		const { ticket } = await buyerItem(locals.user ?? null, params.id, url.searchParams.get('key'));
		return new Response(new Uint8Array(applePass(ticket)), {
			headers: { 'content-type': 'application/vnd.apple.pkpass', 'content-disposition': `attachment; filename="ticket-${params.id.slice(-8)}.pkpass"`, 'cache-control': 'private, no-store' }
		});
	} catch (e) {
		if (e instanceof ApiError) return new Response('Not found', { status: 404 });
		throw e;
	}
};
