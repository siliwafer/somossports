import { api } from '#lib/server/api.ts';
import { opsStreams } from '#lib/server/streams.ts';

/** Staff: every stream live now, and those that ended in the last day. */
export const GET = api(({ user }) => opsStreams(user));
