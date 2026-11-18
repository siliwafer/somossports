import { api } from '#lib/server/api.ts';
import { createTeam, listTeams } from '#lib/server/teams.ts';

export const GET = api(({ user }) => listTeams(user));
export const POST = api(({ user, body }) => createTeam(user, body as any));
