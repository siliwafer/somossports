import { api } from '#lib/server/api.ts';
import { consentQueue } from '#lib/server/ops.ts';

/** Staff: parental consent requests for under-13 logins still waiting on a guardian. */
export const GET = api(({ user }) => consentQueue(user));
