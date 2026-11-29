import { api } from '#lib/server/api.ts';
import { exportAccount } from '#lib/server/ops.ts';

/** Staff: the account's data, for a data request (downloads as JSON). */
export const GET = api(async ({ user, params }) => {
	const data = await exportAccount(user, params.id!);
	return new Response(JSON.stringify(data, null, 2), {
		headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="somossports-${params.id}.json"` }
	});
});
