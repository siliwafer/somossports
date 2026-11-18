import { api } from '#lib/client/api.ts';
import type { CalendarFeed, Household, TeamSummary } from '#lib/types.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, parent }) => {
	const { user } = await parent();
	const [feeds, teams, household] = await Promise.all([
		api.get<CalendarFeed[]>('/calendar/feeds', fetch),
		api.get<TeamSummary[]>('/teams', fetch),
		user?.householdId ? api.get<Household>('/household', fetch) : Promise.resolve(null)
	]);
	return { feeds, teams, household };
};
