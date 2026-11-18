import { api } from '#lib/client/api.ts';
import type { PageLoad } from './$types';

export interface ClubOverview {
	id: string;
	name: string;
	roles: string[];
	totals: { teams: number; players: number; coaches: number; events: number };
	teams: { id: string; name: string; sport: string; season: string; ageGroup: string | null; color: string; rosterCount: number; staff: string | null; upcomingEvents: number }[];
	staff: { userId: string; name: string; email: string; role: string }[];
}

export const load: PageLoad = async ({ fetch, params }) => ({ club: await api.get<ClubOverview>(`/clubs/${params.id}`, fetch) });
