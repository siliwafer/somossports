import { api } from '#lib/client/api.ts';
import type { Profile } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => ({ profile: await api.get<Profile>(`/profiles/${params.id}`, fetch) });
