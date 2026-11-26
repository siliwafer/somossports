import { api } from '#lib/server/api.ts';
import { ticketableMatches } from '#lib/server/tickets.ts';

/** Upcoming league games the organization can sell tickets for. */
export const GET = api(({ user, params }) => ticketableMatches(user, params.id!));
