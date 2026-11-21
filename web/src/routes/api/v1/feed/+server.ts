import { api } from '#lib/server/api.ts';
import { feed } from '#lib/server/streams.ts';

export const GET = api(({ user }) => feed(user));
