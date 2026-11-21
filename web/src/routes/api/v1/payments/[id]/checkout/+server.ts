import { api, origin } from '#lib/server/api.ts';
import { startCheckout } from '#lib/server/payments.ts';

/** Start paying: returns { url } to open (Stripe Checkout). */
export const POST = api(({ user, params, url }) => startCheckout(user, params.id!, origin(url)));
