import { api, origin } from '#lib/server/api.ts';
import { payeeKind, payoutDashboard } from '#lib/server/payouts.ts';

/** Stripe's dashboard for the account (payouts, bank details, tax forms): returns { url } to open. */
export const POST = api(({ user, params, url }) => payoutDashboard(user, payeeKind(params.kind), params.id!, origin(url)));
