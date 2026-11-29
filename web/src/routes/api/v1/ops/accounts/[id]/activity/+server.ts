import { api } from '#lib/server/api.ts';
import { accountActivity } from '#lib/server/ops.ts';

/** Staff: what this person did in the app, and what staff did to their account. ?before=<id> pages back. */
export const GET = api(({ user, params, url }) => accountActivity(user, params.id!, url.searchParams.get('before')));
