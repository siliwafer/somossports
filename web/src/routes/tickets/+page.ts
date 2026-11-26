import { api } from '#lib/client/api.ts';
import type { TicketEventSummary, TicketOrder } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	const [onSale, orders] = await Promise.all([api.get<TicketEventSummary[]>('/public/tickets', fetch), api.get<TicketOrder[]>('/me/ticket-orders', fetch)]);
	return { onSale, orders };
};
