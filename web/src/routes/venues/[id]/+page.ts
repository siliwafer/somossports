import { api } from '#lib/client/api.ts';
import type { VenueDetail } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => ({ venue: await api.get<VenueDetail>(`/venues/${params.id}`, fetch) });
