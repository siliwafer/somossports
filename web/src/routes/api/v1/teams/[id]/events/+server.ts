import { api } from '#lib/server/api.ts';
import { createEvent } from '#lib/server/events.ts';

export const POST = api(({ user, params, body }) => createEvent(user, params.id!, body as any));
