/**
 * Checking tickets in at the gate.
 *
 *  - Admins, ticketing staff and scanners of the event's organization scan.
 *  - A scan reads the QR code, an NFC tap carrying the same code (a phone or a
 *    wristband), or the 8-character code printed under it (for a damaged
 *    screen), and checks the ticket in with one conditional UPDATE, so a
 *    ticket can only get one person in even when two gates scan it at once.
 *  - Anything else is refused with the reason: already used (when, by whom, at
 *    which gate), for another event, refunded, the event was cancelled, or not
 *    a ticket at all. Every scan is logged.
 */
import { all, get, run, now, id } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { orgRoles } from './orgs.ts';
import { canScan } from './venues.ts';
import { looksLikeTicket, sha256, ticketCodeIn } from './ticketcodes.ts';
import { itemLabel } from './tickets.ts';
import { t } from './locale.ts';
import { limit } from './ratelimit.ts';
import type { ScanEvent, ScanLogEntry, ScanMode, ScanOutcome, ScanResult } from '../types.ts';

const clean = (s: unknown, max = 40) => (typeof s === 'string' ? s.trim().slice(0, max) : '');

async function eventFor(user: SessionUser, eventId: string) {
	const e = await get<{ id: string; org_id: string; title: string; status: string; starts_at: string }>('SELECT id, org_id, title, status, starts_at FROM ticket_events WHERE id = ?', eventId);
	if (!e) throw notFound('Event not found');
	if (!canScan(await orgRoles(user.id, e.org_id))) throw forbidden('Only the organization’s ticket staff can scan tickets');
	return e;
}

/** Tickets sold and checked in, for people (entry) or cars (parking). */
async function counts(eventId: string, mode: ScanMode = 'entry') {
	const r = (await get<{ sold: number; checked: number }>(
		"SELECT COUNT(*) sold, COUNT(checked_in_at) checked FROM ticket_items WHERE ticket_event_id = ? AND status = 'sold' AND kind = ?",
		eventId,
		mode === 'parking' ? 'parking' : 'admission'
	))!;
	return { sold: Number(r.sold), checkedIn: Number(r.checked) };
}

/** Events you can scan for: your organizations' ticketed events from yesterday on. */
export async function scannableEvents(user: SessionUser, range?: { from: string; to: string }): Promise<ScanEvent[]> {
	const orgs = (await all<{ org_id: string; role: string }>('SELECT org_id, role FROM org_roles WHERE user_id = ?', user.id))
		.filter((r) => ['admin', 'ticketing', 'scanner'].includes(r.role))
		.map((r) => r.org_id);
	if (!orgs.length) return [];
	const rows = await all<{ id: string; org_name: string; title: string; starts_at: string; venue_name: string; status: ScanEvent['status'] }>(
		`SELECT e.id, o.name org_name, e.title, e.starts_at, v.name venue_name, e.status
		 FROM ticket_events e JOIN organizations o ON o.id = e.org_id JOIN venues v ON v.id = e.venue_id
		 WHERE e.org_id IN (${orgs.map(() => '?').join(',')}) AND e.status IN ('on_sale','closed') AND e.starts_at >= ?${range ? ' AND e.starts_at < ?' : ''}
		 ORDER BY e.starts_at LIMIT 50`,
		...orgs,
		range?.from ?? new Date(Date.now() - 86400_000).toISOString(),
		...(range ? [range.to] : [])
	);
	return Promise.all(
		rows.map(async (r) => {
			const parking = await counts(r.id, 'parking');
			return { id: r.id, orgName: r.org_name, title: r.title, startsAt: r.starts_at, venueName: r.venue_name, status: r.status, ...(await counts(r.id)), parkingSold: parking.sold, parkingIn: parking.checkedIn };
		})
	);
}

interface ItemRow {
	id: string;
	kind: 'admission' | 'parking';
	ticket_event_id: string;
	status: string;
	checked_in_at: string | null;
	checked_in_gate: string | null;
	checked_by_name: string | null;
	section_name: string | null;
	row_label: string | null;
	seat_label: string | null;
	accessible: number | null;
	tier_name: string;
	buyer_name: string;
	org_id: string;
	event_title: string;
	event_starts: string;
	event_status: string;
}

const ITEM = `SELECT i.id, i.kind, i.ticket_event_id, i.status, i.checked_in_at, i.checked_in_gate, u.name checked_by_name, s.name section_name, x.row_label, x.seat_label, x.accessible,
	i.tier_name, o.buyer_name, e.org_id, e.title event_title, e.starts_at event_starts, e.status event_status
	FROM ticket_items i JOIN ticket_orders o ON o.id = i.order_id JOIN ticket_events e ON e.id = i.ticket_event_id LEFT JOIN venue_sections s ON s.id = i.section_id
	LEFT JOIN venue_seats x ON x.id = i.seat_id LEFT JOIN users u ON u.id = i.checked_in_by`;

/** Find the ticket for what was scanned: the QR code, or the short code printed under it (for this event only). */
async function find(eventId: string, code: string) {
	if (looksLikeTicket(code)) return get<ItemRow>(`${ITEM} WHERE i.qr_hash = ?`, sha256(code));
	const short = code.replace(/\s/g, '').toUpperCase();
	if (/^[0-9A-Z]{8}$/.test(short)) return get<ItemRow>(`${ITEM} WHERE i.ticket_event_id = ? AND i.qr_hash IS NOT NULL AND UPPER(RIGHT(i.id, 8)) = ?`, eventId, short);
	return undefined;
}

const when = (iso: string) => new Date(iso).toISOString();

export async function scanTicket(user: SessionUser, eventId: string, input: { code?: unknown; gate?: unknown; mode?: unknown }): Promise<ScanResult> {
	const mode: ScanMode = input.mode === 'parking' ? 'parking' : 'entry';
	const e = await eventFor(user, eventId);
	await limit(`scan:${user.id}`, { max: 240, window: 60 });
	// Read by a camera, an NFC tag or phone (sometimes inside a URI), or typed.
	const code = ticketCodeIn(clean(input.code, 200));
	if (!code) throw badRequest('Scan a ticket or type its code');
	const gate = clean(input.gate) || null;
	const item = await find(eventId, code);
	let outcome: ScanOutcome;
	let message: string;
	let row = item;
	if (!item) {
		outcome = 'not_found';
		message = looksLikeTicket(code) ? t('This ticket isn’t valid. It may have been replaced by a newer one.') : t('That isn’t a Somos Sports ticket.');
	} else if (item.ticket_event_id !== eventId) {
		outcome = 'wrong_event';
		// Only name the other event if it's this organization's.
		message = item.org_id === e.org_id ? t('This ticket is for {0} on {1}.', [item.event_title, item.event_starts.slice(0, 10)]) : t('This ticket is for a different event.');
		row = { ...item, buyer_name: item.org_id === e.org_id ? item.buyer_name : '' };
	} else if ((item.kind === 'parking') !== (mode === 'parking')) {
		outcome = 'wrong_kind';
		message = item.kind === 'parking' ? t('This is a parking pass. Send them to the parking entrance.') : t('This is an entry ticket, not a parking pass.');
	} else if (e.status === 'cancelled') {
		outcome = 'event_cancelled';
		message = t('This event was cancelled.');
	} else if (item.status !== 'sold') {
		outcome = 'void';
		message = t('This ticket was refunded and can’t be used.');
	} else {
		const ts = now();
		const res = await run('UPDATE ticket_items SET checked_in_at = ?, checked_in_by = ?, checked_in_gate = ? WHERE id = ? AND checked_in_at IS NULL AND status = ?', ts, user.id, gate, item.id, 'sold');
		row = await get<ItemRow>(`${ITEM} WHERE i.id = ?`, item.id);
		if (res.changes) {
			outcome = 'admitted';
			message = row!.kind === 'parking' ? t('Go ahead and park.') : t('Welcome in!');
		} else {
			outcome = 'already_used';
			message = row!.checked_in_gate
				? t('Already used at {0} by {1}.', [row!.checked_in_gate, row!.checked_by_name ?? t('staff')])
				: t('Already used, checked in by {0}.', [row!.checked_by_name ?? t('staff')]);
		}
	}
	await run('INSERT INTO ticket_scans (id, ticket_event_id, item_id, result, gate, scanned_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id('scan'), eventId, item && item.ticket_event_id === eventId ? item.id : null, outcome, gate, user.id, now());
	const showTicket = row && outcome !== 'not_found' && !(outcome === 'wrong_event' && row.org_id !== e.org_id);
	return {
		result: outcome,
		ok: outcome === 'admitted',
		message,
		ticket: showTicket
			? { id: row!.id, short: row!.id.slice(-8).toUpperCase(), label: itemLabel(row!.kind, row!.section_name, row!.row_label, row!.seat_label, row!.tier_name), tierName: row!.tier_name, holder: row!.buyer_name, accessible: !!row!.accessible, kind: row!.kind }
			: null,
		checkedInAt: outcome === 'already_used' && row?.checked_in_at ? when(row.checked_in_at) : null,
		checkedInBy: outcome === 'already_used' ? (row?.checked_by_name ?? null) : null,
		gate: outcome === 'already_used' ? (row?.checked_in_gate ?? null) : null,
		mode,
		...(await counts(eventId, mode))
	};
}

/** Undo a check-in made by mistake (the ticket can be scanned again). */
export async function undoCheckIn(user: SessionUser, eventId: string, itemId: string) {
	await eventFor(user, eventId);
	const kind = (await get<{ kind: string }>('SELECT kind FROM ticket_items WHERE id = ? AND ticket_event_id = ?', itemId, eventId))?.kind;
	const r = await run('UPDATE ticket_items SET checked_in_at = NULL, checked_in_by = NULL, checked_in_gate = NULL WHERE id = ? AND ticket_event_id = ? AND checked_in_at IS NOT NULL', itemId, eventId);
	if (!r.changes) throw badRequest('That ticket isn’t checked in');
	await run("INSERT INTO ticket_scans (id, ticket_event_id, item_id, result, scanned_by, created_at) VALUES (?, ?, ?, 'undone', ?, ?)", id('scan'), eventId, itemId, user.id, now());
	return counts(eventId, kind === 'parking' ? 'parking' : 'entry');
}

/** The latest scans at this event. */
export async function scanLog(user: SessionUser, eventId: string, mode: ScanMode = 'entry'): Promise<{ sold: number; checkedIn: number; scans: ScanLogEntry[] }> {
	await eventFor(user, eventId);
	const rows = await all<{ id: string; result: ScanLogEntry['result']; gate: string | null; by_name: string | null; created_at: string; kind: 'admission' | 'parking' | null; tier_name: string | null; section_name: string | null; row_label: string | null; seat_label: string | null; buyer_name: string | null }>(
		`SELECT sc.id, sc.result, sc.gate, u.name by_name, sc.created_at, i.kind, i.tier_name, s.name section_name, x.row_label, x.seat_label, o.buyer_name
		 FROM ticket_scans sc LEFT JOIN users u ON u.id = sc.scanned_by LEFT JOIN ticket_items i ON i.id = sc.item_id
		 LEFT JOIN venue_sections s ON s.id = i.section_id LEFT JOIN venue_seats x ON x.id = i.seat_id LEFT JOIN ticket_orders o ON o.id = i.order_id
		 WHERE sc.ticket_event_id = ? ORDER BY sc.created_at DESC LIMIT 50`,
		eventId
	);
	return {
		...(await counts(eventId, mode)),
		scans: rows.map((r) => ({ id: r.id, kind: r.kind, result: r.result, label: r.kind && r.tier_name ? itemLabel(r.kind, r.section_name, r.row_label, r.seat_label, r.tier_name) : null, holder: r.buyer_name, gate: r.gate, by: r.by_name, at: r.created_at }))
	};
}
