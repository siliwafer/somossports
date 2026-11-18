import { api } from '#lib/server/api.ts';
import { revokeConsentByToken } from '#lib/server/households.ts';

/** Body: { token } from the consent confirmation email. Deletes the child's login. */
export const POST = api(({ body }) => revokeConsentByToken(String(body.token ?? '')), { public: true });
