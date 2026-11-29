import { api } from '#lib/server/api.ts';
import { communications } from '#lib/server/ops.ts';

/** Staff: emails sent to them, their notifications, and push delivery. */
export const GET = api(({ user, params }) => communications(user, params.id!));
