import { api } from '#lib/server/api.ts';
import { acceptInvite } from '#lib/server/teams.ts';

export const POST = api(({ user, body }) => acceptInvite(user, String(body.code ?? ''), body.playerIds ?? []));
