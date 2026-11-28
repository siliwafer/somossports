import { api } from '#lib/server/api.ts';
import { refundTicketOrder } from '#lib/server/tickets.ts';

/** Refund one order: the card gets the money back and its tickets stop working. */
export const POST = api(({ user, params }) => refundTicketOrder(user, params.id!));
