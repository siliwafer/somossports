import { api } from '#lib/server/api.ts';
import { refundAllTickets } from '#lib/server/tickets.ts';

/** A cancelled event: refund every paid order. */
export const POST = api(({ user, params }) => refundAllTickets(user, params.id!));
