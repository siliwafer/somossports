import { api } from '#lib/server/api.ts';
import { getChannel, subscribe } from '#lib/server/chat.ts';
import type { Message } from '#lib/types.ts';

/** Server-sent events: one `message` event per new chat message. */
export const GET = api(async ({ user, params, request }) => {
	await getChannel(user, params.id!); // access check
	const encoder = new TextEncoder();
	let cleanup = () => {};
	const stream = new ReadableStream({
		start(controller) {
			const send = (m: Message) => controller.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify(m)}\n\n`));
			let unsubscribe = () => {};
			subscribe(params.id!, send).then((off) => (unsubscribe = off), (err) => controller.error(err));
			const ping = setInterval(() => controller.enqueue(encoder.encode(': ping\n\n')), 25000);
			cleanup = () => {
				clearInterval(ping);
				unsubscribe();
			};
			request.signal.addEventListener('abort', () => {
				cleanup();
				try { controller.close(); } catch { /* already closed */ }
			});
		},
		cancel() {
			cleanup();
		}
	});
	return new Response(stream, {
		headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' }
	});
});
