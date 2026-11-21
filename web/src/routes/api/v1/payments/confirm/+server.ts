import { api } from '#lib/server/api.ts';
import { confirmCheckout } from '#lib/server/payments.ts';

/** After Stripe sends the payer back: { sessionId }. */
export const POST = api(async ({ body }) => ({ status: await confirmCheckout(String(body.sessionId ?? '')) }));
