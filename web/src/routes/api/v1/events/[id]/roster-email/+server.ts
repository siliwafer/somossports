import { api } from '#lib/server/api.ts';
import { emailRoster } from '#lib/server/trips.ts';

/** Staff: { to: [emails], fields: "position,photo,…", note } — the roster PDF, attached. */
export const POST = api(({ user, params, body }) => emailRoster(user, params.id!, body));
