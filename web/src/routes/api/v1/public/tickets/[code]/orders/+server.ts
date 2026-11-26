import { api, clientIp, origin } from '#lib/server/api.ts';
import { limit, LIMITS } from '#lib/server/ratelimit.ts';
import { placeOrder } from '#lib/server/tickets.ts';

/**
 * Anyone (signed in or a guest): POST { seats: [seatId], ga: [{ sectionId, qty }], name, email }.
 * Holds the tickets and returns { orderId, token, url }: send the buyer to url to pay.
 */
export const POST = api(
	async (event) => {
		await limit(`tickets:${clientIp(event)}`, LIMITS.ticketOrdersPerIp);
		return placeOrder(event.locals.user ?? null, event.params.code!, event.body, origin(event.url));
	},
	{ public: true }
);
