import { api } from '#lib/server/api.ts';
import { refundOrder } from '#lib/server/ops.ts';

/** Staff (finance): refund a ticket order. */
export const POST = api(async ({ user, params }) => {
	await refundOrder(user, params.id!);
});
