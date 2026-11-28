import { api } from '#lib/server/api.ts';
import { buyerOrder, cancelOrder, confirmOrder } from '#lib/server/tickets.ts';

/** The buyer's order: ?token= from the order link, or signed in as the buyer. */
export const GET = api(({ locals, params, url }) => buyerOrder(locals.user ?? null, params.id!, url.searchParams.get('token')), { public: true });
/** Back from checkout: POST { token, session } checks the payment with Stripe. */
export const POST = api(({ locals, params, body, url }) => confirmOrder(locals.user ?? null, params.id!, body.token ?? url.searchParams.get('token'), body.session ?? null), { public: true });
/** The buyer cancelled at checkout: ?token= releases the held seats. */
export const DELETE = api(({ locals, params, url }) => cancelOrder(locals.user ?? null, params.id!, url.searchParams.get('token')), { public: true });
