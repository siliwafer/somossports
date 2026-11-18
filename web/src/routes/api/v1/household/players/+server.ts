import { api } from '#lib/server/api.ts';
import { addPlayer } from '#lib/server/households.ts';

export const POST = api(({ user, body }) => addPlayer(user, body as any));
