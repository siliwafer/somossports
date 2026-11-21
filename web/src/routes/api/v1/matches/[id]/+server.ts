import { api } from '#lib/server/api.ts';
import { updateMatch } from '#lib/server/orgs.ts';

/** Body: { startsAt?, endsAt?, locationName?, address? }. Moves both teams' events too. */
export const PATCH = api(({ user, params, body }) => updateMatch(user, params.id!, body));
