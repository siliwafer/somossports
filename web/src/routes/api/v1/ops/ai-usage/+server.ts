import { api } from '#lib/server/api.ts';
import { notFound } from '#lib/server/errors.ts';
import { isOps } from '#lib/server/imports.ts';
import { aiEnabled, aiModel, aiSpend, recentUsage } from '#lib/server/importai.ts';

/** Staff: what automatic reading has cost this month, against the caps. */
export const GET = api(async ({ user }) => {
	if (!isOps(user)) throw notFound('Not found');
	return { enabled: aiEnabled(), model: aiModel(), ...(await aiSpend()), recent: await recentUsage() };
});
