import { api } from '#lib/server/api.ts';
import { offerSub } from '#lib/server/subs.ts';

/** Body: { playerIds?, message? }. Teens and adults with their own login can leave playerIds out. */
export const POST = api(({ user, params, body }) => offerSub(user, params.id!, body));
