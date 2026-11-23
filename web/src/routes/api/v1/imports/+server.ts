import { api } from '#lib/server/api.ts';
import { createImport, importScopes, isOps, listImports } from '#lib/server/imports.ts';

/** What you can import for (teams, clubs, organizations you run) and your imports. */
export const GET = api(async ({ user }) => ({ scopes: await importScopes(user), imports: await listImports(user), ops: isOps(user) }));
/** Body: { scopeKind: team | club | org, scopeId, title?, note? }. */
export const POST = api(({ user, body }) => createImport(user, body));
