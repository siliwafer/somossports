import { api } from '#lib/server/api.ts';
import { deleteTicketEvent, ticketEventDetail, updateTicketEvent } from '#lib/server/tickets.ts';

/** Staff view: pricing, sales by tier and orders, at the organization's prices. */
export const GET = api(({ user, params }) => ticketEventDetail(user, params.id!));
/** Body: any of { title, description, startsAt, doorsAt, maxPerOrder, status: draft | on_sale | closed | cancelled }. */
export const PATCH = api(({ user, params, body }) => updateTicketEvent(user, params.id!, body));
export const DELETE = api(({ user, params }) => deleteTicketEvent(user, params.id!));
