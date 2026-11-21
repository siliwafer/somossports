import { api } from '#lib/server/api.ts';
import { profile } from '#lib/server/streams.ts';

/** A profile's posts you're allowed to see. "me" means you. */
export const GET = api(({ user, params }) => profile(user, params.id === 'me' ? user.id : params.id!));
