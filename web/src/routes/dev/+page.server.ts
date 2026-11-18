import { error, fail } from '@sveltejs/kit';
import { dev } from '$app/env';
import { all } from '#lib/server/db.ts';
import { outbox } from '#lib/server/email.ts';
import { seed, DEMO_PASSWORD } from '../../../scripts/seed.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Development-only tools for testing on this machine: the emails the server
 * would have sent, the pushes it would have delivered, and a demo data reset.
 * 404 in production builds.
 */
export const load: PageServerLoad = async () => {
	if (!dev) error(404, 'Not found');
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
		emails,
		pushes: pushes.map((p) => ({ ...p, payload: JSON.parse(p.payload) as { title: string; body: string } })),
		devices
	};
};

export const actions: Actions = {
	reset: async () => {
		if (!dev) error(404, 'Not found');
		try {
			await seed('in-place');
			outbox.length = 0;
		} catch (e) {
			return fail(500, { message: String(e) });
		}
		return { reset: true };
	},
	clearInbox: async () => {
		if (!dev) error(404, 'Not found');
		outbox.length = 0;
	}
};
