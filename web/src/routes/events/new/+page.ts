import { api } from '#lib/client/api.ts';
import type { TeamSummary } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, url }) => ({
	teams: (await api.get<TeamSummary[]>('/teams', fetch)).filter((t) => t.canManage),
	teamId: url.searchParams.get('team') ?? ''
});
