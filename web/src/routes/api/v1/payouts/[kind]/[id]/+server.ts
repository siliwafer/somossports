import { api } from '#lib/server/api.ts';
import { payeeKind, payoutAccount } from '#lib/server/payouts.ts';

/** Where an organization (org), club or team gets paid, and what's been sent or is waiting. */
export const GET = api(({ user, params }) => payoutAccount(user, payeeKind(params.kind), params.id!));
