import { api } from '#lib/server/api.ts';
import { deleteEvent, eventDetail, updateEvent } from '#lib/server/events.ts';

export const GET = api(({ user, params }) => eventDetail(user, params.id!));
export const PATCH = api(({ user, params, body }) => updateEvent(user, params.id!, body));
export const DELETE = api(({ user, params }) => deleteEvent(user, params.id!));
