import { api } from '#lib/server/api.ts';
import { listReports } from '#lib/server/chat.ts';

/** Reported messages you review. */
export const GET = api(({ user }) => listReports(user));
