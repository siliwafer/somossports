import { api } from '#lib/server/api.ts';
import { opsReadWithAi } from '#lib/server/imports.ts';

/** Have Claude read this file now (within the spending caps). */
export const POST = api(({ user, params }) => opsReadWithAi(user, params.fileId));
