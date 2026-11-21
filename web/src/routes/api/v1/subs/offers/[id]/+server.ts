import { api } from '#lib/server/api.ts';
import { decideOffer, withdrawOffer } from '#lib/server/subs.ts';

/** Someone on the team decides. Body: { action: accept | decline }. */
export const POST = api(({ user, params, body }) => decideOffer(user, params.id!, body.action));
/** The family takes the offer back. */
export const DELETE = api(({ user, params }) => withdrawOffer(user, params.id!));
