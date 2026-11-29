import { error, fail, redirect } from '@sveltejs/kit';
import { dev } from '$app/env';
import { devToolsOn, reseedState, startReseed } from '#lib/server/devtools.ts';
import { staffRole } from '#lib/server/staff.ts';
import { all } from '#lib/server/db.ts';
import { outbox } from '#lib/server/email.ts';
import { seed, DEMO_PASSWORD } from '../../../scripts/seed.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Test tools: the emails the server would have sent, the pushes it would have delivered, and a
 * reseed of the demo data relative to now. On this machine for anyone; on a deployed test server
 * (SOMOSSPORTS_DEV_TOOLS=yes, never somossports.com) for signed-in Somos Sports staff only.
 * 404 everywhere else.
 */
function allowed(locals: App.Locals, url: URL) {
	if (dev) return;
	if (!devToolsOn()) error(404, 'Not found');
	if (!locals.user) redirect(303, `/login?next=${encodeURIComponent(url.pathname)}`);
	if (!staffRole(locals.user)) error(404, 'Not found');
}

export const load: PageServerLoad = async ({ locals, url }) => {
	allowed(locals, url);
	const emails = [...outbox]
		.reverse()
		.slice(0, 50)
		.map((m, i) => ({
			n: outbox.length - i,
			to: m.to,
			subject: m.subject,
			text: m.text,
			links: [...new Set(m.text.match(/https?:\/\/[^\s)>"]+/g) ?? [])]
		}));
	const pushes = await all<{ id: number; platform: string; status: string; payload: string; created_at: string; last_error: string | null; name: string | null }>(
		`SELECT o.id, o.platform, o.status, o.payload, o.created_at, o.last_error, u.name
		 FROM push_outbox o LEFT JOIN devices d ON d.token = o.device_token LEFT JOIN users u ON u.id = d.user_id
		 ORDER BY o.id DESC LIMIT 40`
	);
	const devices = await all<{ platform: string; environment: string; name: string; updated_at: string }>(
		`SELECT d.platform, d.environment, u.name, d.updated_at FROM devices d JOIN users u ON u.id = d.user_id ORDER BY d.updated_at DESC`
	);
	return {
		password: DEMO_PASSWORD,
		deployed: !dev,
		reseed: { ...reseedState },
		emails,
		pushes: pushes.map((p) => ({ ...p, payload: JSON.parse(p.payload) as { title: string; body: string } })),
		devices
	};
};

export const actions: Actions = {
	reset: async ({ locals, url }) => {
		allowed(locals, url);
		// In the background: the page follows it at /dev/status (everyone is signed out by it).
		if (!startReseed(() => seed('in-place').then(() => (outbox.length = 0)))) return fail(409, { message: 'A reseed is already running.' });
		return { started: true };
	},
	clearInbox: async ({ locals, url }) => {
		allowed(locals, url);
		outbox.length = 0;
	}
};
