import type { RequestHandler } from '@sveltejs/kit';
import { stripeWebhook } from '#lib/server/payments.ts';

/** Stripe calls this when a checkout completes (verified with STRIPE_WEBHOOK_SECRET). */
export const POST: RequestHandler = async ({ request }) => {
	try {
		await stripeWebhook(await request.text(), request.headers.get('stripe-signature'));
		return new Response('ok');
	} catch (err) {
		console.error('[stripe] webhook', err);
		return new Response('bad request', { status: 400 });
	}
};
