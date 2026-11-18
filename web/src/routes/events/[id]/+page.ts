import { api } from '#lib/client/api.ts';
import type { EventDetail } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => ({
	event: await api.get<EventDetail>(`/events/${params.id}`, fetch)
});
