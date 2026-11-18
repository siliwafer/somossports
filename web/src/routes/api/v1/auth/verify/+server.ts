import { api } from '#lib/server/api.ts';
import { confirmEmail } from '#lib/server/accounts.ts';

/** Body: { token } from the emailed link. */
export const POST = api(({ body }) => confirmEmail(String(body.token ?? '')), { public: true });
