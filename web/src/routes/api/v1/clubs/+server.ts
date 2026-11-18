import { api } from '#lib/server/api.ts';
import { createClub, myClubs } from '#lib/server/teams.ts';

export const GET = api(({ user }) => myClubs(user));
export const POST = api(({ user, body }) => createClub(user, String(body.name ?? '')));
