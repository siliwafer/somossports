import { api } from '#lib/server/api.ts';
import { addFile, IMPORT_MAX_BODY } from '#lib/server/imports.ts';

/** Body: { name, type?, data (base64) }. Read at once if we can; Claude or staff otherwise. */
export const POST = api(({ user, params, body }) => addFile(user, params.id, body), { maxBody: IMPORT_MAX_BODY });
