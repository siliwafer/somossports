import { api } from '#lib/server/api.ts';
import { reportMessage } from '#lib/server/chat.ts';

/** Body: { reason }. Goes to the team's staff, the organization, or a minor's guardians. */
export const POST = api(({ user, params, body }) => reportMessage(user, params.id!, body.reason, body.category));
