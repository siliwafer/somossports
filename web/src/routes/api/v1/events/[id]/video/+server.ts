import { api } from '#lib/server/api.ts';
import { gameVideo } from '#lib/server/streams.ts';

export const GET = api(({ user, params }) => gameVideo(user, params.id!));
