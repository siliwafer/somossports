/**
 * Wristbands, badges, cards and lanyards for a ticketed event, ordered by Somos Sports.
 *
 *  - Admins and ticketing staff fill in a request from the event's page: what they want, how
 *    many, by when, the design, where to ship it, who to call and how they'll pay. The event's
 *    details (date, venue, tickets sold, capacity) are kept with it as they were.
 *  - Somos Sports staff are emailed, quote and order from a supplier by hand (/ops/supplies), and
 *    move it along: quoted, ordered, shipped, done (or cancelled). Each step notifies whoever asked.
 *  - Paying: taken out of the event's ticket payouts, or invoiced.
 *  - NFC is a preference for now: the gate reads any tag that carries a ticket's code.
 */
import { all, get, run, now, id } from './db.ts';
import type { SessionUser } from './auth.ts';
import { validEmail } from './auth.ts';
import { badRequest, notFound } from './errors.ts';
import { requireStaff, opsEmailAddresses } from './staff.ts';
import { sendEmail } from './email.ts';
import { notify } from './notify.ts';
import { tl } from './locale.ts';
import { limit } from './ratelimit.ts';
import { ticketEventBasics } from './tickets.ts';
import type { OpsSupplyRequest, SupplyKind, SupplyRequest, SupplyStatus } from '../types.ts';

import { SUPPLY_KIND_LABEL as KIND_TEXT, SUPPLY_MATERIALS, SUPPLY_STATUS_LABEL as STATUS_TEXT } from '../supplies.ts';

export const SUPPLY_KINDS = Object.keys(KIND_TEXT) as SupplyKind[];
const STATUSES = Object.keys(STATUS_TEXT) as SupplyStatus[];

interface Row {
	id: string;
	ticket_event_id: string;
	org_id: string;
	requested_by: string | null;
	requested_by_name: string | null;
	kind: SupplyKind;
	material: string;
	nfc: number;
	quantity: number;
	need_by: string;
	design: string;
	ship_name: string;
	ship_address: string;
	contact_name: string;
	contact_email: string;
	contact_phone: string;
	billing: 'payout' | 'invoice';
	notes: string | null;
	event_snapshot: string;
	status: SupplyStatus;
	staff_note: string | null;
	created_at: string;
	updated_at: string;
}
const SELECT = 'SELECT r.*, u.name requested_by_name FROM supply_requests r LEFT JOIN users u ON u.id = r.requested_by';

const dto = (r: Row): SupplyRequest => ({
	id: r.id,
	ticketEventId: r.ticket_event_id,
	kind: r.kind,
	material: r.material,
	nfc: !!Number(r.nfc),
	quantity: Number(r.quantity),
	needBy: r.need_by,
	design: r.design,
	shipName: r.ship_name,
	shipAddress: r.ship_address,
	contactName: r.contact_name,
	contactEmail: r.contact_email,
	contactPhone: r.contact_phone,
	billing: r.billing,
	notes: r.notes,
	status: r.status,
	staffNote: r.staff_note,
	requestedBy: r.requested_by_name,
	createdAt: r.created_at,
	updatedAt: r.updated_at
});

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function need(v: unknown, max: number, what: string) {
	const s = text(v, max);
	if (!s) throw badRequest(what);
	return s;
}

/** The event's requests, newest first (for its page). Callers check who's asking. */
export async function supplyRequestsFor(eventId: string): Promise<SupplyRequest[]> {
	return (await all<Row>(`${SELECT} WHERE r.ticket_event_id = ? ORDER BY r.created_at DESC`, eventId)).map(dto);
}

export async function listSupplyRequests(user: SessionUser, eventId: string) {
	await ticketEventBasics(user, eventId);
	return supplyRequestsFor(eventId);
}

/** A request from the event's admins or ticketing staff. Every field but notes is required. */
export async function createSupplyRequest(user: SessionUser, eventId: string, input: Record<string, unknown>, origin: string): Promise<SupplyRequest> {
	const e = await ticketEventBasics(user, eventId);
	await limit(`supplies:${user.id}`, { max: 20, window: 3600 });
	const kind = input.kind as SupplyKind;
	if (!SUPPLY_KINDS.includes(kind)) throw badRequest('Choose wristbands, badges, cards or lanyards');
	const material = typeof input.material === 'string' && input.material ? input.material : 'not_sure';
	if (!SUPPLY_MATERIALS[kind].includes(material)) throw badRequest('Choose a material');
	const quantity = Number(input.quantity);
	if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) throw badRequest('How many? A whole number, 1 to 100,000');
	const needBy = text(input.needBy, 10);
	const today = new Date().toISOString().slice(0, 10);
	if (!/^\d{4}-\d{2}-\d{2}$/.test(needBy) || Number.isNaN(Date.parse(needBy))) throw badRequest('When do you need them by?');
	if (needBy < today) throw badRequest('The date you need them by has passed');
	const contactEmail = need(input.contactEmail, 200, 'Add a contact email').toLowerCase();
	if (!validEmail(contactEmail)) throw badRequest('That contact email doesn’t look right');
	const billing = input.billing === 'invoice' ? 'invoice' : input.billing === 'payout' ? 'payout' : null;
	if (!billing) throw badRequest('Choose how you’ll pay');
	const row = {
		design: need(input.design, 2000, 'Describe the design: colors, logo and any text to print'),
		shipName: need(input.shipName, 120, 'Who should we ship them to?'),
		shipAddress: need(input.shipAddress, 500, 'Add a shipping address'),
		contactName: need(input.contactName, 120, 'Add a contact name'),
		contactPhone: need(input.contactPhone, 40, 'Add a contact phone number'),
		notes: text(input.notes, 2000) || null
	};
	const snapshot = { title: e.title, startsAt: e.startsAt, venueName: e.venueName, venueAddress: e.venueAddress, sold: e.sold, capacity: e.capacity, orgName: e.orgName };
	const rid = id('sup');
	const ts = now();
	await run(
		`INSERT INTO supply_requests (id, ticket_event_id, org_id, requested_by, kind, material, nfc, quantity, need_by, design, ship_name, ship_address, contact_name, contact_email, contact_phone, billing, notes, event_snapshot, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		rid, e.id, e.orgId, user.id, kind, material, input.nfc ? 1 : 0, quantity, needBy, row.design, row.shipName, row.shipAddress, row.contactName, contactEmail, row.contactPhone, billing, row.notes, JSON.stringify(snapshot), ts, ts
	);
	const r = (await get<Row>(`${SELECT} WHERE r.id = ?`, rid))!;
	const lines = [
		`${e.orgName} asked for ${quantity} ${KIND_TEXT[kind].toLowerCase()} (${material.replace('_', ' ')}${r.nfc ? ', NFC' : ''}) by ${needBy}.`,
		'',
		`Event: ${e.title}, ${e.startsAt.slice(0, 10)} at ${e.venueName}${e.venueAddress ? ` (${e.venueAddress})` : ''}`,
		`Tickets sold: ${e.sold}${e.capacity == null ? '' : ` of ${e.capacity}`}`,
		'',
		`Design: ${row.design}`,
		`Ship to: ${row.shipName}, ${row.shipAddress}`,
		`Contact: ${row.contactName}, ${contactEmail}, ${row.contactPhone}`,
		`Billing: ${billing === 'payout' ? 'take it out of ticket payouts' : 'invoice'}`,
		...(row.notes ? ['', `Notes: ${row.notes}`] : []),
		'',
		`${origin}/ops/supplies`
	];
	for (const to of await opsEmailAddresses())
		await sendEmail({ to, subject: `Supply request: ${quantity} ${KIND_TEXT[kind].toLowerCase()} for ${e.title} (${e.orgName})`, text: lines.join('\n'), html: '', replyTo: contactEmail }).catch((err) =>
			console.error('[supplies] could not email ops', err)
		);
	return dto(r);
}

// ---------- Somos Sports staff ----------

export async function opsSupplyRequests(user: SessionUser, status?: string | null): Promise<OpsSupplyRequest[]> {
	requireStaff(user);
	const open = status === 'open';
	const rows = await all<Row & { org_name: string }>(
		`SELECT r.*, u.name requested_by_name, o.name org_name FROM supply_requests r LEFT JOIN users u ON u.id = r.requested_by JOIN organizations o ON o.id = r.org_id
		 ${open ? "WHERE r.status NOT IN ('done','cancelled')" : ''} ORDER BY r.need_by, r.created_at LIMIT 500`
	);
	return rows.map((r) => {
		const snap = JSON.parse(r.event_snapshot) as OpsSupplyRequest['event'];
		return { ...dto(r), orgId: r.org_id, orgName: r.org_name, event: { title: snap.title, startsAt: snap.startsAt, venueName: snap.venueName, sold: snap.sold, capacity: snap.capacity } };
	});
}

/** Staff move a request along and tell the organization (a quote, an order number, tracking). */
export async function updateSupplyRequest(user: SessionUser, requestId: string, input: { status?: unknown; staffNote?: unknown }) {
	requireStaff(user);
	const r = await get<Row>(`${SELECT} WHERE r.id = ?`, requestId);
	if (!r) throw notFound('Request not found');
	const status = input.status === undefined ? r.status : (input.status as SupplyStatus);
	if (!STATUSES.includes(status)) throw badRequest('Unknown status');
	const note = input.staffNote === undefined ? r.staff_note : text(input.staffNote, 2000) || null;
	await run('UPDATE supply_requests SET status = ?, staff_note = ?, updated_at = ? WHERE id = ?', status, note, now(), r.id);
	if ((status !== r.status || note !== r.staff_note) && r.requested_by)
		await notify([r.requested_by], {
			kind: 'supply_request',
			title: tl('{0} for your event: {1}', [tl(KIND_TEXT[r.kind]), tl(STATUS_TEXT[status])]),
			body: note ?? '',
			path: `/ticket-events/${r.ticket_event_id}`
		});
	return dto((await get<Row>(`${SELECT} WHERE r.id = ?`, r.id))!);
}
