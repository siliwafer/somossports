import { api } from '#lib/server/api.ts';
import { markLine } from '#lib/server/payments.ts';

/** Coach or organizer: mark paid (cash/check), waived, or due again. Body: { status }. */
export const PATCH = api(({ user, params, body }) => markLine(user, params.id!, body.status));
