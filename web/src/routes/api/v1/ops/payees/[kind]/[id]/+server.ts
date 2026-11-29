import { api } from '#lib/server/api.ts';
import { payeeDetail } from '#lib/server/ops.ts';

/** Staff: an organization or team that collects money: people, payouts, refunds, disputes, reports, history. */
export const GET = api(({ user, params }) => payeeDetail(user, params.kind!, params.id!));
