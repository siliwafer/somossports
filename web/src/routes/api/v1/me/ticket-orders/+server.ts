import { api } from '#lib/server/api.ts';
import { myTicketOrders } from '#lib/server/tickets.ts';

/** Ticket orders you placed while signed in. */
export const GET = api(({ user }) => myTicketOrders(user));
