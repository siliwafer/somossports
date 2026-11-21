import { api } from '#lib/server/api.ts';
import { answerRef, removeRef } from '#lib/server/refs.ts';

/** The ref answers. Body: { action: accept | decline }. */
export const POST = api(({ user, params, body }) => answerRef(user, params.id!, body.action));
/** The organization or coach takes the ref off the game. */
export const DELETE = api(({ user, params }) => removeRef(user, params.id!));
