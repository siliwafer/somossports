import { api } from '#lib/server/api.ts';
import { removeFromRoster, updateRosterEntry } from '#lib/server/teams.ts';

export const PATCH = api(({ user, params, body }) => updateRosterEntry(user, params.id!, params.playerId!, body));
export const DELETE = api(({ user, params }) => removeFromRoster(user, params.id!, params.playerId!));
