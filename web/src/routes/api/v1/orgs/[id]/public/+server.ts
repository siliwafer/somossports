import { api } from '#lib/server/api.ts';
import { setPublic } from '#lib/server/publicpages.ts';

/** Publish (or unpublish) the public league page. Body: { public, slug? }. */
export const PUT = api(({ user, params, body }) => setPublic(user, params.id!, body));
