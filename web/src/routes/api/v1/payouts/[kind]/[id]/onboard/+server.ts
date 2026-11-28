import { api, origin } from '#lib/server/api.ts';
import { payeeKind, startOnboarding } from '#lib/server/payouts.ts';

/** Connect (or finish connecting) a bank account: returns { url }, Stripe's sign-up page, to open. */
export const POST = api(({ user, params, url }) => startOnboarding(user, payeeKind(params.kind), params.id!, origin(url)));
