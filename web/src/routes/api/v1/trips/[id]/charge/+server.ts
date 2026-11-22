import { api } from '#lib/server/api.ts';
import { chargeTrip } from '#lib/server/trips.ts';

/** Staff: { amountCents, split (true = total split across families), title, dueAt, note } */
export const POST = api(({ user, params, body }) => chargeTrip(user, params.id!, body));
