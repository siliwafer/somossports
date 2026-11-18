import { api } from '#lib/server/api.ts';
import { createPlayerLogin, removePlayerLogin } from '#lib/server/households.ts';

export const POST = api(({ user, body, params }) => createPlayerLogin(user, params.id!, body as any));
export const DELETE = api(({ user, params }) => removePlayerLogin(user, params.id!));
