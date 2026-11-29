import { api } from '#lib/server/api.ts';
import { updateSupplyRequest } from '#lib/server/supplies.ts';

/** Staff: { status?: submitted | quoted | ordered | shipped | done | cancelled, staffNote? }. The organization is notified. */
export const PATCH = api(({ user, params, body }) => updateSupplyRequest(user, params.id!, body));
