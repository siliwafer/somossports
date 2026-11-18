import { api } from '#lib/server/api.ts';
import { teenActivity } from '#lib/server/households.ts';

export const GET = api(({ user, params }) => teenActivity(user, params.id!));
