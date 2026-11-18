import { api } from '#lib/server/api.ts';
import { restoreEvent } from '#lib/server/events.ts';

export const POST = api(({ user, params }) => restoreEvent(user, params.id!));
