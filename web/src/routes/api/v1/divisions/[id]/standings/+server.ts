import { api } from '#lib/server/api.ts';
import { standings } from '#lib/server/scores.ts';

export const GET = api(({ params }) => standings(params.id!));
