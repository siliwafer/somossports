import { api } from '#lib/server/api.ts';
import { opsImports } from '#lib/server/imports.ts';

/** Somos Sports staff: every import, waiting ones first. ?status= to filter. */
export const GET = api(({ user, url }) => opsImports(user, url.searchParams.get('status')));
