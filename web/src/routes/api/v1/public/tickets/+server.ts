import { api } from '#lib/server/api.ts';
import { onSaleEvents } from '#lib/server/tickets.ts';

/** Anyone: events with tickets on sale, soonest first. ?q= searches titles, organizations and venues. */
export const GET = api(({ url }) => onSaleEvents(url.searchParams.get('q')), { public: true });
