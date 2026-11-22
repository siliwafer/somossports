import { api } from '#lib/server/api.ts';
import { playerScouts } from '#lib/server/recruiting.ts';

export const GET = api(({ user, params }) => playerScouts(user, params.id!));
