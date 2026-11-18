import { all, run } from './db.ts';

/**
 * Push delivery worker. Notifications are queued in push_outbox by notify.ts;
 * this drains the queue every few seconds.
 *
 * APNs (iOS) and FCM (Android) need credentials that only exist in a real
 * deployment, so the senders below log in development. To go live, set
 * APNS_KEY_ID / APNS_TEAM_ID / APNS_KEY (p8) and FCM_SERVICE_ACCOUNT (JSON)
 * and replace the two send functions with HTTP/2 calls to
 * api.push.apple.com and fcm.googleapis.com/v1.
 */

interface OutboxRow {
	id: number;
	device_token: string;
	platform: 'ios' | 'android' | 'web';
	payload: string;
}

async function sendApns(token: string, payload: unknown) {
	if (!process.env.APNS_KEY) {
		console.info(`[push:ios] ${token.slice(0, 8)}… ${JSON.stringify(payload)}`);
		return true;
	}
	throw new Error('APNs sender not configured: see src/lib/server/push.ts');
}

async function sendFcm(token: string, payload: unknown) {
	if (!process.env.FCM_SERVICE_ACCOUNT) {
		console.info(`[push:android] ${token.slice(0, 8)}… ${JSON.stringify(payload)}`);
		return true;
	}
	throw new Error('FCM sender not configured: see src/lib/server/push.ts');
}

export async function drainOutbox(limit = 100) {
	const rows = all<OutboxRow>("SELECT * FROM push_outbox WHERE status = 'pending' ORDER BY id LIMIT ?", limit);
	for (const row of rows) {
		const payload = JSON.parse(row.payload);
		try {
			if (row.platform === 'ios') await sendApns(row.device_token, payload);
			else if (row.platform === 'android') await sendFcm(row.device_token, payload);
			run("UPDATE push_outbox SET status = 'sent' WHERE id = ?", row.id);
		} catch (err) {
			console.error('[push] failed', err);
			run("UPDATE push_outbox SET status = 'failed' WHERE id = ?", row.id);
		}
	}
}

let started = false;
export function startPushWorker() {
	if (started || process.env.NODE_ENV === 'test') return;
	started = true;
	setInterval(() => void drainOutbox(), 5000).unref();
}
