import { api } from '#lib/server/api.ts';
import { opsGetImport } from '#lib/server/imports.ts';

export const GET = api(({ user, params }) => opsGetImport(user, params.id));
