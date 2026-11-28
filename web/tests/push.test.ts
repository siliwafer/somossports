import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { seed } from '../scripts/seed.ts';
import { get, all, run, closeDb } from '../src/lib/server/db.ts';
import { findUserByEmail, createSession, destroySession, sha256 } from '../src/lib/server/auth.ts';
import { notify } from '../src/lib/server/notify.ts';
import { drainOutbox, senders, apnsBody, fcmMessage, PushError, type PushPayload } from '../src/lib/server/push.ts';

process.env.NODE_ENV = 'test';

let anaId = '';
async function register(token: string, platform: 'ios' | 'android', environment = 'production') {
	const session = await createSession(anaId, platform);
	await run(
		'INSERT INTO devices (token, user_id, session_hash, platform, environment, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
		token,
		anaId,
		sha256(session),
		platform,
		environment,
		new Date().toISOString()
	);
	return session;
}
let notice = { kind: 'event_cancelled' as const, title: 'Cancelled', body: 'Practice is off', eventId: 'evt_1' };

before(async () => {
	await seed(':memory:');
	anaId = (await findUserByEmail('ana@demo.somossports.com'))!.id;
	notice = { ...notice, eventId: (await get<{ id: string }>('SELECT id FROM events LIMIT 1'))!.id };
});
after(closeDb);

test('notify queues one push per device and the worker sends each once', async () => {
	await run('DELETE FROM devices');
	await run('DELETE FROM push_outbox');
	await register('ios-token-1', 'ios', 'sandbox');
	await register('android-token-1', 'android');
	const sent: [string, string, string, PushPayload][] = [];
	senders.ios = async (t, env, p) => void sent.push(['ios', t, env, p]);
	senders.android = async (t, env, p) => void sent.push(['android', t, env, p]);

	await notify([anaId], notice);
	assert.equal(await drainOutbox(), 2);
	assert.equal(await drainOutbox(), 0, 'nothing sent twice');
	assert.deepEqual(sent.map((s) => s.slice(0, 3)).sort(), [['android', 'android-token-1', 'production'], ['ios', 'ios-token-1', 'sandbox']]);
	assert.equal(sent[0][3].body, 'Practice is off');
});

test('a token Apple or Google rejects is deleted; temporary errors back off and retry', async () => {
	await run('DELETE FROM devices');
	await run('DELETE FROM push_outbox');
	await register('dead-token', 'ios');
	await register('flaky-token', 'android');
	senders.ios = async () => {
		throw new PushError('APNs 410 Unregistered', false, true);
	};
	let calls = 0;
	senders.android = async () => {
		calls++;
		throw new PushError('FCM 503 UNAVAILABLE', true);
	};
	await notify([anaId], notice);
	await drainOutbox();
	assert.equal(await get("SELECT 1 FROM devices WHERE token = 'dead-token'"), undefined);
	const flaky = (await get<{ status: string; not_before: string }>("SELECT status, not_before FROM push_outbox WHERE device_token = 'flaky-token'"))!;
	assert.equal(flaky.status, 'pending');
	assert.ok(new Date(flaky.not_before) > new Date(), 'waits before retrying');
	await drainOutbox();
	assert.equal(calls, 1, 'not retried before the backoff');
	senders.android = async () => {};
	await run("UPDATE push_outbox SET not_before = NULL WHERE device_token = 'flaky-token'");
	await drainOutbox();
	assert.equal((await get<{ status: string }>("SELECT status FROM push_outbox WHERE device_token = 'flaky-token'"))!.status, 'sent');
});

test('signing out stops pushes to that device', async () => {
	await run('DELETE FROM devices');
	const session = await register('phone', 'ios');
	await destroySession(session);
	assert.equal((await all('SELECT 1 FROM devices')).length, 0);
});

test('payloads: APNs alert wakes the app for schedule changes; FCM is data-only strings', () => {
	const a = apnsBody(notice);
	assert.deepEqual(a.aps.alert, { title: 'Cancelled', body: 'Practice is off' });
	assert.equal(a.aps['content-available'], 1);
	assert.equal(a.eventId, notice.eventId);
	assert.equal(apnsBody({ ...notice, kind: 'chat', channelId: 'ch_1' }).aps['content-available'], undefined);
	const f = fcmMessage('tok', notice);
	assert.equal(f.message.android.priority, 'HIGH');
	assert.ok(Object.values(f.message.data).every((v) => typeof v === 'string'));
	assert.equal('notification' in f.message, false);
});

test('APNs provider token is a valid ES256 JWT', async () => {
	const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	process.env.APNS_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().replace(/\n/g, '\\n');
	process.env.APNS_KEY_ID = 'KEY123';
	process.env.APNS_TEAM_ID = 'TEAM456';
	const { apnsAuthForTest } = await import('../src/lib/server/push.ts');
	const jwt = apnsAuthForTest();
	const [h, c, s] = jwt.split('.');
	assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url').toString()), { alg: 'ES256', kid: 'KEY123' });
	assert.equal(JSON.parse(Buffer.from(c, 'base64url').toString()).iss, 'TEAM456');
	assert.ok(verify('sha256', Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
	delete process.env.APNS_KEY;
});

test('the notification feed follows the reader’s current language', async () => {
	const { tl, withLocale } = await import('../src/lib/server/locale.ts');
	const { noticeText } = await import('../src/lib/server/notify.ts');
	await run('DELETE FROM notifications WHERE user_id = ?', anaId);
	await notify([anaId], { kind: 'event_cancelled', title: tl('Cancelled: {0}', ['Practice']), body: tl('Families are notified.') });
	const row = (await get<{ title: string; body: string; texts: string | null }>('SELECT title, body, texts FROM notifications WHERE user_id = ?', anaId))!;
	assert.equal(withLocale('es', () => noticeText(row)).title, 'Cancelado: Practice');
	assert.equal(withLocale('zh', () => noticeText(row)).body, '会通知各家庭。');
	assert.equal(withLocale('en', () => noticeText(row)).title, 'Cancelled: Practice');
});
