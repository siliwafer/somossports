import { api } from '#lib/client/api.ts';
import type { Household } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => ({ household: await api.get<Household>('/household', fetch) });
