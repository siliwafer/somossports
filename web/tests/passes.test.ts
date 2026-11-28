import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, createVerify } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import forge from 'node-forge';
import { seed } from '../scripts/seed.ts';
import { get, all, closeDb } from '../src/lib/server/db.ts';
import { loadUser, findUserByEmail } from '../src/lib/server/auth.ts';
import { outbox } from '../src/lib/server/email.ts';
import { publicTicketEvent, placeOrder, buyerOrder, buyerItem, buyerOrderTickets, resendTickets, onSaleEvents } from '../src/lib/server/tickets.ts';
import { reissueTicket, sha256, looksLikeTicket } from '../src/lib/server/ticketcodes.ts';
import { ticketsPdf } from '../src/lib/server/ticketmail.ts';
import { applePass, appleWalletReady, googleWalletUrl, googleWalletReady } from '../src/lib/server/wallets.ts';
import { unzip } from '../src/lib/server/zip.ts';
import { ApiError } from '../src/lib/server/errors.ts';

process.env.NODE_ENV = 'test';
const BASE = 'https://tickets.example.test';
let code: string;

before(async () => {
	await seed(':memory:');
	code = (await onSaleEvents('Spring Showcase'))[0].code;
});
after(async () => {
	await closeDb();
});

async function buy(seats = 2, ga = 1, extra: Record<string, unknown> = {}) {
	const ev = await publicTicketEvent(code);
	const open = ev.sections.flatMap((s) => s.seats.filter((x) => x.tierId && !x.taken)).slice(0, seats).map((x) => x.id);
	const lawn = ev.sections.find((s) => s.kind === 'ga' && s.tierId)!;
	return placeOrder(null, code, { seats: open, ga: ga ? [{ sectionId: lawn.id, qty: ga }] : [], name: 'Riley Buyer', email: 'riley@example.com', ...extra }, BASE);
}

test('paid orders issue unique, unguessable QR codes; only their hashes are stored', async () => {
	const placed = await buy(2, 2);
	const order = await buyerOrder(null, placed.orderId, placed.token);
	assert.equal(order.status, 'paid');
	assert.equal(order.items.length, 4);
	const codes = order.items.map((i) => i.qr!);
	assert.ok(codes.every((c) => looksLikeTicket(c) && c.length >= 30));
	assert.equal(new Set(codes).size, 4, 'every ticket has its own code');
	const rows = await all<{ id: string; qr_hash: string; qr_nonce: string }>('SELECT id, qr_hash, qr_nonce FROM ticket_items WHERE order_id = ?', placed.orderId);
	for (const r of rows) {
		const item = order.items.find((i) => i.id === r.id)!;
		assert.equal(r.qr_hash, sha256(item.qr!), 'the stored hash matches the code');
		assert.ok(!item.qr!.includes(r.id) && !item.qr!.includes(r.qr_nonce), 'the code does not expose ids');
	}
	assert.ok(!JSON.stringify(await all('SELECT * FROM ticket_items WHERE order_id = ?', placed.orderId)).includes(codes[0]), 'codes themselves are never stored');
	// Showing it again gives the same code; reissuing makes a new one.
	assert.deepEqual((await buyerOrder(null, placed.orderId, placed.token)).items.map((i) => i.qr), codes);
	await reissueTicket(order.items[0].id);
	const again = await buyerOrder(null, placed.orderId, placed.token);
	assert.notEqual(again.items.find((i) => i.id === order.items[0].id)!.qr, codes[0]);
	assert.ok(!(await get('SELECT 1 FROM ticket_items WHERE qr_hash = ?', sha256(codes[0]))), 'the old code no longer matches anything');
});

test('the buyer gets an email with each ticket, its QR code and a PDF', async () => {
	outbox.length = 0;
	const placed = await buy(1, 1);
	const mail = outbox.find((m) => m.to === 'riley@example.com')!;
	assert.ok(mail, 'tickets are emailed on payment');
	assert.match(mail.subject, /Spring Showcase/);
	assert.ok(mail.html.includes(`${BASE}/t/${code}/order/${placed.orderId}?token=`), 'links to the order page');
	assert.equal((mail.html.match(/qr\.png\?key=/g) ?? []).length, 2, 'one QR code per ticket');
	assert.match(mail.html, /Row [A-Z]+, seat \d+/);
	const pdf = mail.attachments!.find((a) => a.filename === 'tickets.pdf')!;
	assert.equal(pdf.content.subarray(0, 5).toString(), '%PDF-');
	// The email's key opens the order and each ticket, and nothing else.
	const key = new URL(mail.html.match(/href="([^"]*\/order\/[^"]*)"/)![1].replace(/&amp;/g, '&')).searchParams.get('token')!;
	assert.equal((await buyerOrder(null, placed.orderId, key)).status, 'paid');
	const order = await buyerOrder(null, placed.orderId, key);
	const { ticket } = await buyerItem(null, order.items[0].id, key);
	assert.equal(ticket.qr, order.items[0].qr);
	await assert.rejects(buyerItem(null, order.items[0].id, 'nope'), ApiError);
	const other = await buy(1, 0);
	await assert.rejects(buyerItem(null, order.items[0].id, other.token), ApiError, 'another order’s key does not open this ticket');
	assert.ok((await buyerOrder(null, placed.orderId, key)).pdfUrl?.includes('/tickets.pdf?key='));
	// Asking again sends it again (a few times an hour).
	outbox.length = 0;
	await resendTickets(null, placed.orderId, key, BASE);
	assert.equal(outbox.length, 1);
	// In Spanish for a Spanish speaker.
	const marco = (await loadUser((await findUserByEmail('marco@demo.somossports.com'))!.id))!;
	outbox.length = 0;
	const ev = await publicTicketEvent(code);
	const seat = ev.sections.flatMap((s) => s.seats.filter((x) => x.tierId && !x.taken))[0];
	await placeOrder({ ...marco, locale: 'es' }, code, { seats: [seat.id] }, BASE);
	assert.match(outbox[0].subject, /boletos/i);
});

test('the PDF has every ticket, one a page', async () => {
	const placed = await buy(3, 0);
	const o = await buyerOrderTickets(null, placed.orderId, placed.token);
	const pdf = await ticketsPdf(o);
	assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
	assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, 3, 'one ticket a page');
});

/** A throwaway signing certificate (and a stand-in for Apple's WWDR certificate). */
function selfSigned(cn: string) {
	const keys = forge.pki.rsa.generateKeyPair(1024);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = '01';
	cert.validity.notBefore = new Date(Date.now() - 86400_000);
	cert.validity.notAfter = new Date(Date.now() + 86400_000);
	cert.setSubject([{ name: 'commonName', value: cn }]);
	cert.setIssuer([{ name: 'commonName', value: cn }]);
	cert.sign(keys.privateKey, forge.md.sha256.create());
	return { cert: forge.pki.certificateToPem(cert), key: forge.pki.privateKeyToPem(keys.privateKey) };
}

test('Apple Wallet: a signed .pkpass with the ticket’s QR code', async () => {
	assert.equal(appleWalletReady(), false);
	const placed = await buy(1, 0);
	const order = await buyerOrder(null, placed.orderId, placed.token);
	assert.equal(order.items[0].appleWalletUrl, null, 'no pass link until Apple Wallet is set up');

	const pass = selfSigned('Pass Type ID: pass.com.siliwafer.somossports.test');
	const wwdr = selfSigned('Apple Worldwide Developer Relations');
	Object.assign(process.env, {
		APPLE_PASS_TYPE_ID: 'pass.com.siliwafer.somossports.test',
		APPLE_TEAM_ID: 'TEAM123456',
		APPLE_PASS_CERT: Buffer.from(pass.cert).toString('base64'),
		APPLE_PASS_KEY: pass.key.replace(/\n/g, '\\n'),
		APPLE_WWDR_CERT: wwdr.cert
	});
	try {
		assert.ok(appleWalletReady());
		const withPass = await buyerOrder(null, placed.orderId, placed.token);
		assert.ok(withPass.items[0].appleWalletUrl?.includes(`/ticket-items/${withPass.items[0].id}/pass.pkpass?key=`));
		const { ticket } = await buyerItem(null, withPass.items[0].id, placed.token);
		const files = unzip(applePass(ticket));
		for (const name of ['pass.json', 'manifest.json', 'signature', 'icon.png', 'icon@2x.png', 'logo.png']) assert.ok(files.has(name), name);
		const json = JSON.parse(files.get('pass.json')!.toString());
		assert.equal(json.passTypeIdentifier, 'pass.com.siliwafer.somossports.test');
		assert.equal(json.teamIdentifier, 'TEAM123456');
		assert.equal(json.serialNumber, ticket.itemId);
		assert.equal(json.barcodes[0].message, ticket.qr);
		assert.equal(json.barcodes[0].format, 'PKBarcodeFormatQR');
		assert.ok(json.eventTicket.secondaryFields.some((f: { key: string; value: string }) => f.key === 'seat' && f.value === ticket.seat));
		const manifest = JSON.parse(files.get('manifest.json')!.toString());
		for (const [name, sha] of Object.entries(manifest)) assert.equal(sha, createHash('sha1').update(files.get(name)!).digest('hex'), `${name} hash`);
		assert.ok(!('manifest.json' in manifest) && !('signature' in manifest));
		// The signature is PKCS#7 over the manifest, signed by the pass certificate.
		const p7 = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(files.get('signature')!.toString('binary'))) as forge.pkcs7.PkcsSignedData;
		assert.ok(p7.certificates.some((c) => c.subject.getField('CN').value === 'Pass Type ID: pass.com.siliwafer.somossports.test'));
		assert.ok(p7.certificates.some((c) => c.subject.getField('CN').value === 'Apple Worldwide Developer Relations'));
		// When openssl is around, check the signature itself.
		const dir = mkdtempSync(join(tmpdir(), 'pkpass-'));
		writeFileSync(join(dir, 'manifest.json'), files.get('manifest.json')!);
		writeFileSync(join(dir, 'signature'), files.get('signature')!);
		try {
			execFileSync('openssl', ['smime', '-verify', '-binary', '-inform', 'DER', '-in', join(dir, 'signature'), '-content', join(dir, 'manifest.json'), '-noverify', '-out', '/dev/null'], { stdio: 'pipe' });
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`signature check failed: ${(err as { stderr?: Buffer }).stderr?.toString()}`);
		}
	} finally {
		for (const k of ['APPLE_PASS_TYPE_ID', 'APPLE_TEAM_ID', 'APPLE_PASS_CERT', 'APPLE_PASS_KEY', 'APPLE_WWDR_CERT']) delete process.env[k];
	}
});

test('Google Wallet: a signed "Save to Google Wallet" link for each ticket', async () => {
	assert.equal(googleWalletReady(), false);
	const placed = await buy(1, 1);
	assert.ok((await buyerOrder(null, placed.orderId, placed.token)).items.every((i) => i.googleWalletUrl === null));
	const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
	process.env.GOOGLE_WALLET_ISSUER_ID = '3388000000012345678';
	process.env.GOOGLE_WALLET_CREDENTIALS = Buffer.from(JSON.stringify({ client_email: 'wallet@somossports-test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) })).toString('base64');
	try {
		assert.ok(googleWalletReady());
		const order = await buyerOrder(null, placed.orderId, placed.token);
		const url = order.items[0].googleWalletUrl!;
		assert.ok(url.startsWith('https://pay.google.com/gp/v/save/'));
		const [h, c, s] = url.split('/').pop()!.split('.');
		assert.ok(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url')), 'signed by the service account');
		const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
		assert.equal(claims.aud, 'google');
		assert.equal(claims.typ, 'savetowallet');
		assert.equal(claims.iss, 'wallet@somossports-test.iam.gserviceaccount.com');
		const obj = claims.payload.eventTicketObjects[0];
		assert.equal(obj.barcode.type, 'QR_CODE');
		assert.equal(obj.barcode.value, order.items[0].qr);
		assert.ok(obj.id.startsWith('3388000000012345678.') && /^[\w.-]+$/.test(obj.id));
		assert.equal(obj.classId, claims.payload.eventTicketClasses[0].id);
		assert.equal(claims.payload.eventTicketClasses[0].eventName.defaultValue.value, 'Spring Showcase: Thunder vs Hawks');
		// A general-admission ticket has no row or seat.
		const ga = order.items.find((i) => !i.row)!;
		const gaObj = JSON.parse(Buffer.from(ga.googleWalletUrl!.split('/').pop()!.split('.')[1], 'base64url').toString()).payload.eventTicketObjects[0];
		assert.equal(gaObj.seatInfo.row, undefined);
		assert.equal(googleWalletUrl([], BASE), null);
	} finally {
		delete process.env.GOOGLE_WALLET_ISSUER_ID;
		delete process.env.GOOGLE_WALLET_CREDENTIALS;
	}
});
