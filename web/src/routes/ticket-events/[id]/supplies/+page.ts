import { api } from '#lib/client/api.ts';
import type { TicketEventDetail } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params, parent }) => ({ event: await api.get<TicketEventDetail>(`/ticket-events/${params.id}`, fetch), user: (await parent()).user });
