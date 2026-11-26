import { api } from '#lib/client/api.ts';
import type { TicketOrder } from '#lib/types.ts';
import type { PageLoad } from './$types';

/** The buyer's order, opened with the link's token (or signed in as the buyer). Back from Stripe, it confirms the payment. */
export const load: PageLoad = async ({ fetch, params, url }) => {
	const token = url.searchParams.get('token');
	const session = url.searchParams.get('session');
	const order = session
		? await api.post<TicketOrder>(`/public/ticket-orders/${params.id}`, { token, session }, fetch)
		: await api.get<TicketOrder>(`/public/ticket-orders/${params.id}${token ? `?token=${encodeURIComponent(token)}` : ''}`, fetch);
	return { order, token };
};
