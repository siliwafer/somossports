import { api } from '#lib/server/api.ts';
import { orgToday } from '#lib/server/roles.ts';

/** Organizer mode's Today. ?from&to: the viewer's day. */
export const GET = api(({ user, params, url }) => orgToday(user, params.id!, { from: url.searchParams.get('from'), to: url.searchParams.get('to') }));
