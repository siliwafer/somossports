import { api, origin } from '#lib/server/api.ts';
import { confirmConsent } from '#lib/server/households.ts';

/** Body: { token } from the consent email. Creates the child's restricted login. */
export const POST = api(({ body, url }) => confirmConsent(String(body.token ?? ''), origin(url)), { public: true });
