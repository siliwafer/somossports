import { api } from '#lib/server/api.ts';
import { publicTicketEvent } from '#lib/server/tickets.ts';

/** Anyone: the sale page's event, chart, tiers (buyer totals) and what's still available. */
export const GET = api(({ params }) => publicTicketEvent(params.code!), { public: true });
