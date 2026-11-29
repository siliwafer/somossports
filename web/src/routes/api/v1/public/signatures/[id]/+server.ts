import { api } from '#lib/server/api.ts';
import { signatureCheck } from '#lib/server/formpdf.ts';
import { limit } from '#lib/server/ratelimit.ts';
import { clientIp } from '#lib/server/api.ts';

/** Public: is this signed copy real and unchanged? ?c= is the code printed on it. No names or answers. */
export const GET = api(
	async (event) => {
		await limit(`verify:${clientIp(event)}`, { max: 60, window: 60 });
		return signatureCheck(event.params.id!, event.url.searchParams.get('c') ?? '');
	},
	{ public: true }
);
