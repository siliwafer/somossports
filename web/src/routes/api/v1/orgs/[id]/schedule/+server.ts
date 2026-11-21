import { api } from '#lib/server/api.ts';
import { orgSchedule } from '#lib/server/roles.ts';

/** Organizer mode's schedule: every game by field. ?from&to (default: the next 7 days). */
export const GET = api(({ user, params, url }) => orgSchedule(user, params.id!, { from: url.searchParams.get('from'), to: url.searchParams.get('to') }));
