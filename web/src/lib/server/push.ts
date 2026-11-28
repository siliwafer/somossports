import http2 from 'node:http2';
import { createPrivateKey, sign, type KeyObject } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { all, run, tx } from './db.ts';

/**
 * Push delivery worker. notify.ts queues one row per device in push_outbox;
 * this drains the queue every few seconds and sends through:
 *
 * - APNs (iOS): HTTP/2 to api.push.apple.com with a token-based (.p8) key.
 *   Set APNS_KEY (the .p8 file contents), APNS_KEY_ID, APNS_TEAM_ID and
 *   optionally APNS_TOPIC (the bundle id, default com.siliwafer.somossports).
 * - FCM HTTP v1 (Android): set FCM_SERVICE_ACCOUNT to the Firebase service
 *   account JSON.
 *
 * Without credentials a platform's pushes are logged instead (development).
 * Tokens that Apple or Google report as no longer valid are deleted.
 */

export interface PushPayload {
	title: string;
	body: string;
	kind: string;
	eventId?: string;
	channelId?: string;
	/** A page to open when tapped, e.g. /forms/frm_1. */
	path?: string;
}

interface OutboxRow {
	id: number;
	device_token: string;
	platform: 'ios' | 'android' | 'web';
	environment: string;
	payload: string;
	attempts: number;
}

/** A failed send. `retry` false = don't try again; `dropToken` = forget the device. */
export class PushError extends Error {
	readonly retry: boolean;
	readonly dropToken: boolean;
	constructor(message: string, retry: boolean, dropToken = false) {
		super(message);
		this.retry = retry;
		this.dropToken = dropToken;
	}
}

const MAX_ATTEMPTS = 5;

// ---------------------------------------------------------------- JWT helpers

const b64url = (data: string | Buffer) => Buffer.from(data).toString('base64url');

function jwt(header: object, claims: object, key: KeyObject, alg: 'ES256' | 'RS256') {
	const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
	const sig =
		alg === 'ES256'
			? sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' })
			: sign('sha256', Buffer.from(input), key);
	return `${input}.${b64url(sig)}`;
}

/** Env values pasted into dashboards often have literal "\n" instead of newlines. */
const pem = (s: string) => s.replace(/\\n/g, '\n').trim();

// ---------------------------------------------------------------------- APNs

const apnsConfigured = () => !!(process.env.APNS_KEY && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID);

let apnsJwt: { token: string; at: number } | null = null;
function apnsAuth() {
	// Apple wants the token refreshed at most every 20 minutes and at least every hour.
	if (apnsJwt && Date.now() - apnsJwt.at < 40 * 60_000) return apnsJwt.token;
	const key = createPrivateKey(pem(process.env.APNS_KEY!));
	const iat = Math.floor(Date.now() / 1000);
	const token = jwt({ alg: 'ES256', kid: process.env.APNS_KEY_ID }, { iss: process.env.APNS_TEAM_ID, iat }, key, 'ES256');
	apnsJwt = { token, at: Date.now() };
	return token;
}

const apnsSessions = new Map<string, http2.ClientHttp2Session>();
function apnsSession(host: string) {
	let s = apnsSessions.get(host);
	if (!s || s.closed || s.destroyed) {
		s = http2.connect(`https://${host}`);
		s.on('error', (err) => console.error(`[push:ios] connection error`, err.message));
		s.on('close', () => apnsSessions.delete(host));
		s.unref();
		apnsSessions.set(host, s);
	}
	return s;
}

/** The APNs JSON body. Exported for tests. */
export function apnsBody(p: PushPayload) {
	const scheduleChange = p.kind !== 'chat';
	return {
		aps: {
			alert: { title: p.title, body: p.body },
			sound: 'default',
			'thread-id': p.channelId ?? p.eventId ?? p.kind,
			// Wakes the app to re-sync the phone calendar after a schedule change.
			...(scheduleChange ? { 'content-available': 1 } : {})
		},
		kind: p.kind,
		...(p.eventId ? { eventId: p.eventId } : {}),
		...(p.channelId ? { channelId: p.channelId } : {}),
		...(p.path ? { path: p.path } : {})
	};
}

async function sendApns(token: string, environment: string, p: PushPayload) {
	if (!apnsConfigured()) {
		if (localDelivery() && environment === 'sandbox' && (await simulatorPush(p))) return;
		console.info(`[push:ios] (not configured) ${token.slice(0, 8)}… ${p.title}: ${p.body}`);
		return;
	}
	// SOMOSSPORTS_APNS_HOST points at a local fake in tests.
	const host = process.env.SOMOSSPORTS_APNS_HOST || (environment === 'sandbox' ? 'api.sandbox.push.apple.com' : 'api.push.apple.com');
	const body = JSON.stringify(apnsBody(p));
	const { status, text } = await new Promise<{ status: number; text: string }>((resolve, reject) => {
		const req = apnsSession(host).request({
			':method': 'POST',
			':path': `/3/device/${encodeURIComponent(token)}`,
			authorization: `bearer ${apnsAuth()}`,
			'apns-topic': process.env.APNS_TOPIC || 'com.siliwafer.somossports',
			'apns-push-type': 'alert',
			'apns-priority': '10',
			'apns-expiration': String(Math.floor(Date.now() / 1000) + 86400),
			'content-type': 'application/json'
		});
		let status = 0;
		let text = '';
		req.setTimeout(15_000, () => req.close(http2.constants.NGHTTP2_CANCEL));
		req.on('response', (h) => (status = Number(h[':status'])));
		req.setEncoding('utf8');
		req.on('data', (c) => (text += c));
		req.on('end', () => resolve({ status, text }));
		req.on('error', reject);
		req.end(body);
	}).catch((err) => {
		throw new PushError(`APNs connection: ${err.message}`, true);
	});
	if (status === 200) return;
	const reason = (() => {
		try {
			return JSON.parse(text).reason as string;
		} catch {
			return text;
		}
	})();
	if (reason === 'ExpiredProviderToken') apnsJwt = null;
	// 410 Unregistered: app removed. BadDeviceToken: wrong environment or garbage.
	const dead = status === 410 || reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic';
	const retry = status === 429 || status >= 500 || reason === 'ExpiredProviderToken';
	throw new PushError(`APNs ${status} ${reason}`, retry, dead);
}

// ----------------------------------------------------------------------- FCM

interface ServiceAccount {
	project_id: string;
	client_email: string;
	private_key: string;
	token_uri?: string;
}

let serviceAccount: ServiceAccount | null | undefined;
function fcmAccount() {
	if (serviceAccount === undefined) {
		const raw = process.env.FCM_SERVICE_ACCOUNT;
		serviceAccount = null;
		if (raw) {
			try {
				// Accept the JSON itself or base64 of it (easier to paste into some dashboards).
				const json = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
				serviceAccount = JSON.parse(json);
			} catch {
				console.error('[push:android] FCM_SERVICE_ACCOUNT is not valid JSON');
			}
		}
	}
	return serviceAccount;
}

let fcmToken: { value: string; expires: number } | null = null;
let fcmTokenRequest: Promise<string> | null = null;
/** One OAuth request at a time, however many pushes are sending in parallel. */
function fcmAccessToken(sa: ServiceAccount) {
	if (fcmToken && Date.now() < fcmToken.expires - 60_000) return Promise.resolve(fcmToken.value);
	fcmTokenRequest ??= fetchFcmAccessToken(sa).finally(() => (fcmTokenRequest = null));
	return fcmTokenRequest;
}
async function fetchFcmAccessToken(sa: ServiceAccount) {
	const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
	const iat = Math.floor(Date.now() / 1000);
	const assertion = jwt(
		{ alg: 'RS256', typ: 'JWT' },
		{ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: tokenUri, iat, exp: iat + 3600 },
		createPrivateKey(pem(sa.private_key)),
		'RS256'
	);
	const res = await fetch(tokenUri, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
		signal: AbortSignal.timeout(15_000)
	});
	if (!res.ok) throw new PushError(`Google OAuth ${res.status} ${(await res.text()).slice(0, 200)}`, res.status >= 500);
	const data = (await res.json()) as { access_token: string; expires_in: number };
	fcmToken = { value: data.access_token, expires: Date.now() + data.expires_in * 1000 };
	return fcmToken.value;
}

/**
 * The FCM message. Data-only, so the app always builds the notification
 * itself (its own channels, tap target, and a calendar re-sync). Exported for tests.
 */
export function fcmMessage(token: string, p: PushPayload) {
	const data: Record<string, string> = { title: p.title, body: p.body, kind: p.kind };
	if (p.eventId) data.eventId = p.eventId;
	if (p.channelId) data.channelId = p.channelId;
	if (p.path) data.path = p.path;
	return { message: { token, data, android: { priority: 'HIGH', ttl: '86400s' } } };
}

async function sendFcm(token: string, p: PushPayload) {
	const sa = fcmAccount();
	if (!sa) {
		if (localDelivery() && token.startsWith('dev:') && (await emulatorPush(p))) return;
		console.info(`[push:android] (not configured) ${token.slice(0, 8)}… ${p.title}: ${p.body}`);
		return;
	}
	const base = process.env.SOMOSSPORTS_FCM_URL || 'https://fcm.googleapis.com';
	const res = await fetch(`${base}/v1/projects/${sa.project_id}/messages:send`, {
		method: 'POST',
		headers: { authorization: `Bearer ${await fcmAccessToken(sa)}`, 'content-type': 'application/json' },
		body: JSON.stringify(fcmMessage(token, p)),
		signal: AbortSignal.timeout(15_000)
	}).catch((err) => {
		throw new PushError(`FCM connection: ${err.message}`, true);
	});
	if (res.ok) return;
	const text = await res.text();
	let code = '';
	try {
		const err = JSON.parse(text).error;
		code = err?.details?.find((d: { errorCode?: string }) => d.errorCode)?.errorCode ?? err?.status ?? '';
	} catch {
		/* not JSON */
	}
	if (res.status === 401) fcmToken = null;
	const dead = code === 'UNREGISTERED' || res.status === 404;
	const retry = res.status === 401 || res.status === 429 || res.status >= 500 || code === 'UNAVAILABLE' || code === 'INTERNAL';
	throw new PushError(`FCM ${res.status} ${code} ${text.slice(0, 200)}`, retry, dead);
}

// ------------------------------------------------- local delivery (development)
//
// Without APNs or FCM credentials, development servers on a Mac hand pushes
// straight to the booted iOS Simulator (`xcrun simctl push`) and to the
// Android emulator (a broadcast that only debug builds listen for), so the
// apps can be tested on this machine. SOMOSSPORTS_LOCAL_PUSH=0 turns it off.

const localDelivery = () => process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test' && process.env.SOMOSSPORTS_LOCAL_PUSH !== '0';

function exec(cmd: string, args: string[], input?: string) {
	return new Promise<{ ok: boolean; stdout: string }>((resolve) => {
		const child = execFile(cmd, args, { timeout: 10_000 }, (err, stdout) => resolve({ ok: !err, stdout: String(stdout) }));
		if (input !== undefined) child.stdin?.end(input);
	});
}

/** Every booted simulator gets it; ones without the app just refuse. */
async function simulatorPush(p: PushPayload) {
	if (process.platform !== 'darwin') return false;
	const list = await exec('xcrun', ['simctl', 'list', 'devices', 'booted', '-j']);
	if (!list.ok) return false;
	const booted = Object.values(JSON.parse(list.stdout).devices as Record<string, { udid: string; name: string }[]>).flat();
	const bundle = process.env.APNS_TOPIC || 'com.siliwafer.somossports';
	const payload = JSON.stringify(apnsBody(p));
	const results = await Promise.all(booted.map(async (d) => ((await exec('xcrun', ['simctl', 'push', d.udid, bundle, '-'], payload)).ok ? d.name : null)));
	const reached = results.filter(Boolean);
	if (reached.length) console.info(`[push:ios] delivered to ${reached.join(', ')}: ${p.title}`);
	return reached.length > 0;
}

function adbPath() {
	const sdks = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, `${homedir()}/Library/Android/sdk`, '/opt/homebrew/share/android-commandlinetools'];
	for (const sdk of sdks) if (sdk && existsSync(`${sdk}/platform-tools/adb`)) return `${sdk}/platform-tools/adb`;
	return 'adb';
}

async function emulatorPush(p: PushPayload) {
	// adb shell joins its arguments into one remote command line, so quote each value.
	const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
	const extras = Object.entries(fcmMessage('', p).message.data).flatMap(([k, v]) => ['--es', k, q(v)]);
	const { ok } = await exec(adbPath(), ['-e', 'shell', 'am', 'broadcast', '-a', 'com.siliwafer.somossports.DEV_PUSH', '-p', 'com.siliwafer.somossports', ...extras]);
	if (ok) console.info(`[push:android] delivered to the Android emulator: ${p.title}`);
	return ok;
}

// -------------------------------------------------------------------- worker

/** Pluggable for tests. */
export const senders = {
	ios: (token: string, environment: string, p: PushPayload) => sendApns(token, environment, p),
	android: (token: string, _environment: string, p: PushPayload) => sendFcm(token, p)
};

/**
 * Sends up to `limit` queued pushes. Rows are claimed with SKIP LOCKED so
 * several app instances can drain the queue without sending twice.
 */
export async function drainOutbox(limit = 100) {
	const nowIso = new Date().toISOString();
	const rows = await tx(() =>
		all<OutboxRow>(
			// not_before doubles as a lease: if this instance dies mid-send, housekeeping re-queues the row.
			`UPDATE push_outbox SET status = 'sending', attempts = attempts + 1, not_before = ?
			 WHERE id IN (SELECT id FROM push_outbox
			   WHERE status = 'pending' AND (not_before IS NULL OR not_before <= ?)
			   ORDER BY id LIMIT ? FOR UPDATE SKIP LOCKED)
			 RETURNING *`,
			new Date(Date.now() + 10 * 60_000).toISOString(),
			nowIso,
			limit
		)
	);
	await Promise.all(
		rows.map(async (row) => {
			const payload = JSON.parse(row.payload) as PushPayload;
			try {
				if (row.platform === 'ios') await senders.ios(row.device_token, row.environment, payload);
				else if (row.platform === 'android') await senders.android(row.device_token, row.environment, payload);
				await run("UPDATE push_outbox SET status = 'sent', last_error = NULL WHERE id = ?", row.id);
			} catch (err) {
				const e = err instanceof PushError ? err : new PushError(String(err), true);
				const retry = e.retry && row.attempts < MAX_ATTEMPTS;
				if (!e.retry || !retry) console.error(`[push:${row.platform}] gave up on #${row.id}: ${e.message}`);
				// Backoff: 30 s, 2 min, 8 min, 32 min.
				const wait = 30_000 * 4 ** (row.attempts - 1);
				await run(
					'UPDATE push_outbox SET status = ?, last_error = ?, not_before = ? WHERE id = ?',
					retry ? 'pending' : 'failed',
					e.message.slice(0, 500),
					retry ? new Date(Date.now() + wait).toISOString() : null,
					row.id
				);
				if (e.dropToken) {
					await run('DELETE FROM devices WHERE token = ?', row.device_token);
					await run("UPDATE push_outbox SET status = 'failed', last_error = 'token no longer valid' WHERE device_token = ? AND status = 'pending'", row.device_token);
				}
			}
		})
	);
	return rows.length;
}

let started = false;
export function startPushWorker() {
	if (started || process.env.NODE_ENV === 'test') return;
	started = true;
	if (!apnsConfigured()) console.info('[push] APNs not configured: iOS pushes are logged only');
	if (!fcmAccount()) console.info('[push] FCM not configured: Android pushes are logged only');
	setInterval(() => void drainOutbox().catch((err) => console.error('[push] drain failed', err)), 3000).unref();
	setInterval(() => void housekeeping().catch(() => {}), 10 * 60_000).unref();
}

async function housekeeping() {
	// A row stuck in 'sending' means an instance died mid-send: try it again.
	await run("UPDATE push_outbox SET status = 'pending' WHERE status = 'sending' AND not_before < ?", new Date().toISOString());
	// Sent pushes are only kept a week.
	await run("DELETE FROM push_outbox WHERE status IN ('sent','failed') AND created_at < ?", new Date(Date.now() - 7 * 86400_000).toISOString());
}
export const apnsAuthForTest = () => apnsAuth();
