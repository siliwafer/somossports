import { api } from '#lib/client/api.ts';
import type { Household, TeamEvent, TeamSummary } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, parent }) => {
	const { user } = await parent();
	// Signed out: the landing page, which needs no data.
	if (!user) return { landing: true as const, events: [] as TeamEvent[], mineIds: [] as string[], teams: [] as TeamSummary[], household: null as Household | null };
	const from = new Date(Date.now() - 6 * 3600_000).toISOString();
	const to = new Date(Date.now() + 90 * 86400_000).toISOString();
	const [events, mine, teams, household] = await Promise.all([
		api.get<TeamEvent[]>(`/events?scope=all&from=${from}&to=${to}`, fetch),
		api.get<TeamEvent[]>(`/events?scope=mine&from=${from}&to=${to}`, fetch),
		api.get<TeamSummary[]>('/teams', fetch),
		user?.householdId ? api.get<Household>('/household', fetch) : Promise.resolve(null)
	]);
	return { landing: false as const, events, mineIds: mine.map((e) => e.id), teams, household };
};
