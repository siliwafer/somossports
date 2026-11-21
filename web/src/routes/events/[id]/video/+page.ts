import { api } from '#lib/client/api.ts';
import type { GameVideo } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => ({ video: await api.get<GameVideo>(`/events/${params.id}/video`, fetch) });
