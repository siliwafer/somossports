import { api, origin } from '#lib/server/api.ts';
import { resendTickets } from '#lib/server/tickets.ts';

/** POST { token }: email the tickets again (signed in as the buyer, or with the order's key). */
export const POST = api(({ locals, params, body, url }) => resendTickets(locals.user ?? null, params.id!, body.token ?? null, origin(url)), { public: true });
