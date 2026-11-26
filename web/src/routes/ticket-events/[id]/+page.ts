import { api } from '#lib/client/api.ts';
import type { TicketEventDetail } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => ({ event: await api.get<TicketEventDetail>(`/ticket-events/${params.id}`, fetch) });
