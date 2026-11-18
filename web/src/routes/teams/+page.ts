import { api } from '#lib/client/api.ts';
import type { TeamSummary } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => ({ teams: await api.get<TeamSummary[]>('/teams', fetch) });
