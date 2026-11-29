import { api } from '#lib/server/api.ts';
import { staffLog } from '#lib/server/ops.ts';

/** Staff: everything staff have done, newest first. ?before=<id> pages back. */
export const GET = api(({ user, url }) => staffLog(user, url.searchParams.get('before')));
