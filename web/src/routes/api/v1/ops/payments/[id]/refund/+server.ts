import { api } from '#lib/server/api.ts';
import { refundPayment } from '#lib/server/ops.ts';

/** Staff (finance): refund a card payment for dues, fees or registration. */
export const POST = api(async ({ user, params }) => {
	await refundPayment(user, params.id!);
});
