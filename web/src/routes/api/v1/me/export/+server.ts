import { api } from '#lib/server/api.ts';
import { exportData } from '#lib/server/accounts.ts';

/** Download everything we hold about this account (and a guardian's children) as JSON. */
export const GET = api(async ({ user }) => {
	const data = await exportData(user);
	return new Response(JSON.stringify(data, null, 2), {
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'content-disposition': `attachment; filename="somossports-data-${new Date().toISOString().slice(0, 10)}.json"`,
			'cache-control': 'no-store'
		}
	});
});
