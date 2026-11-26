import { api } from '#lib/server/api.ts';
import { createTicketEvent, listTicketEvents } from '#lib/server/tickets.ts';

/** The organization's ticketed events (any staff). */
export const GET = api(({ user, params }) => listTicketEvents(user, params.id!));
/** Body: { venueId, title?, startsAt?, doorsAt?, description?, matchId?, maxPerOrder? }. A league game fills in its title and time. */
export const POST = api(({ user, params, body }) => createTicketEvent(user, params.id!, body));
