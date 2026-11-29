/**
 * Ticket codes: what's in each ticket's QR code, and the keys in buyers' links.
 *
 *  - A QR code is "TL1-" + an HMAC of the ticket's id and a random nonce,
 *    under TICKET_SECRET. It can't be guessed or worked out from ids, it can be
 *    shown again (apps, email, wallets) without storing it, and a new nonce
 *    reissues it (the old code stops working). Only its SHA-256 is stored; the
 *    gate looks tickets up by that.
 *  - An order's key (in emailed links) is an HMAC of the order id, so the
 *    links in an email work without the server keeping the key around.
 *  - TICKET_SECRET should be set in production (any long random string).
 *    Without it a secret is generated once and kept in the database.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { all, get, run, now } from './db.ts';

const PREFIX = 'TL1-';
let cached: string | null = null;

async function secret() {
	const env = process.env.TICKET_SECRET?.trim();
	if (env) return env;
	if (cached) return cached;
	const row = await get<{ value: string }>("SELECT value FROM app_secrets WHERE name = 'tickets'");
	if (row) return (cached = row.value);
	await run("INSERT INTO app_secrets (name, value, created_at) VALUES ('tickets', ?, ?) ON CONFLICT (name) DO NOTHING", randomBytes(32).toString('hex'), now());
	return (cached = (await get<{ value: string }>("SELECT value FROM app_secrets WHERE name = 'tickets'"))!.value);
}

const mac = async (data: string, length = 32) => createHmac('sha256', await secret()).update(data).digest('base64url').slice(0, length);
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** The QR code for a ticket. */
export async function qrPayload(itemId: string, nonce: string) {
	return PREFIX + (await mac(`ticket:${itemId}:${nonce}`));
}

/** Does this look like one of our codes (before looking it up)? */
export const looksLikeTicket = (s: string) => s.startsWith(PREFIX) && /^[\w-]{20,64}$/.test(s.slice(PREFIX.length));

/**
 * The ticket code inside what a scanner read, when it isn't just the code: an NFC
 * wristband or card can carry it as a URI (e.g. https://…/t?c=TL1-…) or in a
 * longer text record. Returns the text as it was when there's no code in it.
 */
export function ticketCodeIn(s: string) {
	if (looksLikeTicket(s)) return s;
	const m = /(?:^|[^\w-])(TL1-[\w-]{20,64})(?![\w-])/.exec(s);
	return m ? m[1] : s;
}

/** Give every sold ticket in the order its code (once). Returns how many were issued now. */
export async function issueTickets(orderId: string) {
	const items = await all<{ id: string }>("SELECT id FROM ticket_items WHERE order_id = ? AND status = 'sold' AND qr_hash IS NULL", orderId);
	for (const item of items) {
		const nonce = randomBytes(12).toString('base64url');
		await run('UPDATE ticket_items SET qr_nonce = ?, qr_hash = ?, issued_at = ? WHERE id = ? AND qr_hash IS NULL', nonce, sha256(await qrPayload(item.id, nonce)), now(), item.id);
	}
	return items.length;
}

/** A new code for a ticket: the old one stops working at the gate. */
export async function reissueTicket(itemId: string) {
	const nonce = randomBytes(12).toString('base64url');
	await run("UPDATE ticket_items SET qr_nonce = ?, qr_hash = ?, issued_at = ? WHERE id = ? AND status = 'sold'", nonce, sha256(await qrPayload(itemId, nonce)), now(), itemId);
}

/** The key in links to an order (the order page, its tickets, passes). */
export const orderKey = (orderId: string) => mac(`order:${orderId}`, 32);

export async function checkOrderKey(orderId: string, key: string | null) {
	if (!key) return false;
	const want = Buffer.from(await orderKey(orderId));
	const got = Buffer.from(key);
	return want.length === got.length && timingSafeEqual(want, got);
}
