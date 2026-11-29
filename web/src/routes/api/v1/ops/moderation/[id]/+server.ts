import { api } from '#lib/server/api.ts';
import { closeReport } from '#lib/server/moderation.ts';

/** Staff (moderators): close a report. Body: { outcome: actioned|dismissed, note? } */
export const POST = api(async ({ user, params, body }) => {
	await closeReport(user, params.id!, body);
});
