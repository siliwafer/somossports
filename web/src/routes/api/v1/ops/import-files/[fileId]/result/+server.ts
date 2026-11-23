import { api } from '#lib/server/api.ts';
import { opsSetResult } from '#lib/server/imports.ts';

/** Body: { proposal (object or JSON text, see docs/IMPORTS.md), note? }. */
export const POST = api(({ user, params, body }) => opsSetResult(user, params.fileId, body), { maxBody: 2 * 1024 * 1024 });
