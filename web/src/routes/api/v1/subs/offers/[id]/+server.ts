import { api } from '#lib/server/api.ts';
import { decideOffer, removeSub, withdrawOffer } from '#lib/server/subs.ts';

/** Someone on the team decides. Body: { action: accept | decline | remove } (remove takes back an accepted sub). */
export const POST = api(({ user, params, body }) => (body.action === 'remove' ? removeSub(user, params.id!) : decideOffer(user, params.id!, body.action)));
/** The family takes the offer back. */
export const DELETE = api(({ user, params }) => withdrawOffer(user, params.id!));
