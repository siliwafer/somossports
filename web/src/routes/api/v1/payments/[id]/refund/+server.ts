import { api } from '#lib/server/api.ts';
import { refundLine } from '#lib/server/payments.ts';

/** Give a card payment back (the team or organization that asked for it). */
export const POST = api(({ user, params }) => refundLine(user, params.id!));
