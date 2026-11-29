/**
 * Venues: facilities an organization runs, with seating charts for ticketing.
 *
 *  - A chart starts from an uploaded top-down image of the venue. Sections are
 *    polygons drawn over it: reserved seating (rows of seats placed on the
 *    image) or general admission (a capacity, no seats).
 *  - Positions are fractions (0..1) of the image's width and height, so a
 *    re-uploaded image at another size keeps everything in place.
 *  - Admins and ticketing staff edit venues; every member of the
 *    organization's staff can see them (scanners need the chart at the gate).
 *  - The chart image itself is public: buyers see it when they pick seats.
 */
import { all, get, run, now, id, tx, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { orgRoles } from './orgs.ts';
import { isOps, requireStaff } from './staff.ts';
import { staffAudit } from './audit.ts';
import type { ChartPoint, OrgRole, VenueDetail, VenueSeat, VenueSection, VenueSummary } from '../types.ts';

const clean = (s: unknown, max = 100) => (typeof s === 'string' ? s.trim().slice(0, max) : '');

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_SEATS_PER_SECTION = 5000;
export const MAX_SEATS_PER_VENUE = 60000;
const MAX_SECTIONS = 300;
const MAX_GA = 200000;

/** Admins and ticketing staff run venues and sales. */
export const canTicket = (roles: OrgRole[]) => roles.includes('admin') || roles.includes('ticketing');
/** Admins, ticketing staff and scanners check tickets in. */
export const canScan = (roles: OrgRole[]) => canTicket(roles) || roles.includes('scanner');

interface VenueRow {
	id: string;
	org_id: string;
	name: string;
	address: string | null;
	image_width: number | null;
	image_height: number | null;
	image_at: string | null;
	org_name: string;
}

async function venueRow(venueId: string) {
	const v = await get<VenueRow>(
		'SELECT v.id, v.org_id, v.name, v.address, v.image_width, v.image_height, v.image_at, o.name org_name FROM venues v JOIN organizations o ON o.id = v.org_id WHERE v.id = ?',
		venueId
	);
	if (!v) throw notFound('Venue not found');
	return v;
}

/** Any staff role sees a venue; editing needs admin or ticketing. Somos Sports staff can do both, to help build charts. */
async function access(user: SessionUser, orgId: string, edit: boolean) {
	if (isOps(user)) return ['admin'] as OrgRole[];
	const roles = await orgRoles(user.id, orgId);
	if (edit ? !canTicket(roles) : !roles.length) throw forbidden(edit ? 'Only admins and ticketing staff can change venues' : 'Only organization staff can see this venue');
	return roles;
}

async function sectionRow(sectionId: string) {
	const s = await get<{ id: string; venue_id: string; org_id: string; kind: VenueSection['kind'] }>(
		'SELECT s.id, s.venue_id, s.kind, v.org_id FROM venue_sections s JOIN venues v ON v.id = s.venue_id WHERE s.id = ?',
		sectionId
	);
	if (!s) throw notFound('Section not found');
	return s;
}

const touch = (venueId: string) => run('UPDATE venues SET updated_at = ? WHERE id = ?', now(), venueId);

export function imageUrl(v: { id: string; image_at: string | null }) {
	return v.image_at ? `/api/v1/venues/${v.id}/image?v=${encodeURIComponent(v.image_at)}` : null;
}

// ---------- Lists ----------

export async function venueSummaries(orgId: string): Promise<VenueSummary[]> {
	const rows = await all<{ id: string; org_id: string; name: string; address: string | null; image_at: string | null; sections: number; seats: number; ga: number }>(
		`SELECT v.id, v.org_id, v.name, v.address, v.image_at,
		   (SELECT COUNT(*) FROM venue_sections s WHERE s.venue_id = v.id) sections,
		   (SELECT COUNT(*) FROM venue_seats x WHERE x.venue_id = v.id) seats,
		   (SELECT COALESCE(SUM(capacity), 0) FROM venue_sections s WHERE s.venue_id = v.id AND s.kind = 'ga') ga
		 FROM venues v WHERE v.org_id = ? ORDER BY v.name`,
		orgId
	);
	return rows.map((r) => ({
		id: r.id,
		orgId: r.org_id,
		name: r.name,
		address: r.address,
		capacity: Number(r.seats) + Number(r.ga),
		sectionCount: Number(r.sections),
		hasChart: !!r.image_at
	}));
}

export async function listVenues(user: SessionUser, orgId: string) {
	await access(user, orgId, false);
	return venueSummaries(orgId);
}

// ---------- Venues ----------

export async function venueDetail(user: SessionUser, venueId: string): Promise<VenueDetail> {
	const v = await venueRow(venueId);
	const roles = await access(user, v.org_id, false);
	return buildDetail(v, canTicket(roles));
}

async function buildDetail(v: VenueRow, canManage: boolean): Promise<VenueDetail> {
	const sections = await all<{ id: string; name: string; kind: VenueSection['kind']; color: string; shape: string; capacity: number | null }>(
		'SELECT id, name, kind, color, shape, capacity FROM venue_sections WHERE venue_id = ? ORDER BY sort, created_at',
		v.id
	);
	const seats = await all<{ id: string; section_id: string; row_label: string; seat_label: string; x: number; y: number; accessible: number }>(
		'SELECT id, section_id, row_label, seat_label, x, y, accessible FROM venue_seats WHERE venue_id = ? ORDER BY sort',
		v.id
	);
	const bySection = new Map<string, VenueSeat[]>();
	for (const s of seats) {
		const list = bySection.get(s.section_id) ?? [];
		list.push({ id: s.id, row: s.row_label, seat: s.seat_label, x: Number(s.x), y: Number(s.y), accessible: !!s.accessible });
		bySection.set(s.section_id, list);
	}
	const out: VenueSection[] = sections.map((s) => {
		const list = bySection.get(s.id) ?? [];
		return { id: s.id, name: s.name, kind: s.kind, color: s.color, points: JSON.parse(s.shape) as ChartPoint[], capacity: s.kind === 'ga' ? Number(s.capacity ?? 0) : list.length, seats: list };
	});
	return {
		id: v.id,
		orgId: v.org_id,
		orgName: v.org_name,
		name: v.name,
		address: v.address,
		capacity: out.reduce((a, s) => a + s.capacity, 0),
		sectionCount: out.length,
		hasChart: !!v.image_at,
		imageUrl: imageUrl(v),
		imageWidth: v.image_width,
		imageHeight: v.image_height,
		sections: out,
		canManage
	};
}

export async function createVenue(user: SessionUser, orgId: string, input: { name?: unknown; address?: unknown }) {
	await access(user, orgId, true);
	const name = clean(input.name, 80);
	if (!name) throw badRequest('Venue name is required');
	const vid = id('ven');
	const ts = now();
	await run('INSERT INTO venues (id, org_id, name, address, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', vid, orgId, name, clean(input.address, 200) || null, user.id, ts, ts);
	return venueDetail(user, vid);
}

export async function updateVenue(user: SessionUser, venueId: string, input: { name?: unknown; address?: unknown }) {
	const v = await venueRow(venueId);
	await access(user, v.org_id, true);
	if (input.name !== undefined) {
		const name = clean(input.name, 80);
		if (!name) throw badRequest('Venue name is required');
		await run('UPDATE venues SET name = ? WHERE id = ?', name, venueId);
	}
	if (input.address !== undefined) await run('UPDATE venues SET address = ? WHERE id = ?', clean(input.address, 200) || null, venueId);
	await touch(venueId);
	return venueDetail(user, venueId);
}

export async function deleteVenue(user: SessionUser, venueId: string) {
	const v = await venueRow(venueId);
	await access(user, v.org_id, true);
	// Ticket history keeps a venue: say so plainly instead of failing.
	if (await get('SELECT 1 FROM ticket_events WHERE venue_id = ?', venueId)) throw badRequest('This venue has ticketed events. Delete or keep those events first; a venue with sold tickets stays for the records.');
	await run('DELETE FROM venues WHERE id = ?', venueId);
}

// ---------- Chart image ----------

/** Width and height read from a PNG or JPEG header, or null if it's neither. */
export function imageSize(b: Buffer): { type: 'image/png' | 'image/jpeg'; width: number; height: number } | null {
	if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('ascii', 12, 16) === 'IHDR') {
		return { type: 'image/png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
	}
	if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
		let i = 2;
		while (i + 9 < b.length) {
			if (b[i] !== 0xff) return null;
			const marker = b[i + 1];
			if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
				i += 2;
				continue;
			}
			const len = b.readUInt16BE(i + 2);
			// Start-of-frame markers (not DHT 0xC4, JPG 0xC8 or DAC 0xCC) carry the size.
			if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
				return { type: 'image/jpeg', height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
			}
			i += 2 + len;
		}
	}
	return null;
}

/** A JPEG or PNG, as a data URL or base64. Sections and seats stay where they are. */
export async function setVenueImage(user: SessionUser, venueId: string, image: unknown) {
	const v = await venueRow(venueId);
	await access(user, v.org_id, true);
	if (image === null || image === '') {
		await run('UPDATE venues SET image = NULL, image_width = NULL, image_height = NULL, image_at = NULL, updated_at = ? WHERE id = ?', now(), venueId);
		return venueDetail(user, venueId);
	}
	if (typeof image !== 'string') throw badRequest('image must be a base64 JPEG or PNG');
	const b64 = image.replace(/^data:image\/(jpeg|jpg|png);base64,/, '').replace(/\s/g, '');
	const bytes = Buffer.from(b64, 'base64');
	if (bytes.length > MAX_IMAGE_BYTES) throw badRequest('That image is too large (4 MB at most)');
	const size = imageSize(bytes);
	if (!size || !size.width || !size.height) throw badRequest('The chart must be a JPEG or PNG image');
	if (size.width > 8000 || size.height > 8000) throw badRequest('That image is too large (8000 pixels a side at most)');
	const ts = now();
	await run('UPDATE venues SET image = ?, image_width = ?, image_height = ?, image_at = ?, updated_at = ? WHERE id = ?', bytes.toString('base64'), size.width, size.height, ts, ts, venueId);
	return venueDetail(user, venueId);
}

export async function venueImage(venueId: string) {
	const row = await get<{ image: string | null }>('SELECT image FROM venues WHERE id = ?', venueId);
	if (!row?.image) return null;
	const bytes = Buffer.from(row.image, 'base64');
	return { bytes, type: imageSize(bytes)?.type ?? 'image/jpeg' };
}

// ---------- Sections ----------

function points(input: unknown): ChartPoint[] {
	if (!Array.isArray(input) || input.length < 3 || input.length > 200) throw badRequest('A section needs 3 to 200 points');
	return input.map((p) => {
		if (!Array.isArray(p) || p.length !== 2 || !p.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)) throw badRequest('Points are [x, y] fractions between 0 and 1');
		return [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5] as ChartPoint;
	});
}

function color(input: unknown) {
	if (typeof input !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(input)) throw badRequest('color must look like #2f6fde');
	return input.toLowerCase();
}

function capacity(input: unknown) {
	const n = Number(input);
	if (!Number.isInteger(n) || n < 1 || n > MAX_GA) throw badRequest('General admission needs a capacity of at least 1');
	return n;
}

export async function createSection(user: SessionUser, venueId: string, input: { name?: unknown; kind?: unknown; color?: unknown; points?: unknown; capacity?: unknown }) {
	const v = await venueRow(venueId);
	await access(user, v.org_id, true);
	const name = clean(input.name, 60);
	if (!name) throw badRequest('Section name is required');
	const kind = input.kind === 'ga' ? 'ga' : input.kind === 'reserved' || input.kind === undefined ? 'reserved' : null;
	if (!kind) throw badRequest('kind must be reserved or ga');
	const shape = points(input.points);
	const n = Number((await get<{ n: number }>('SELECT COUNT(*) n FROM venue_sections WHERE venue_id = ?', venueId))!.n);
	if (n >= MAX_SECTIONS) throw badRequest('This venue has as many sections as it can hold');
	const ts = now();
	const sid = id('sec');
	await run(
		'INSERT INTO venue_sections (id, venue_id, name, kind, shape, color, capacity, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
		sid,
		venueId,
		name,
		kind,
		JSON.stringify(shape),
		input.color === undefined ? '#2f6fde' : color(input.color),
		kind === 'ga' ? capacity(input.capacity) : null,
		n,
		ts,
		ts
	);
	await touch(venueId);
	return venueDetail(user, venueId);
}

export async function updateSection(user: SessionUser, sectionId: string, input: { name?: unknown; kind?: unknown; color?: unknown; points?: unknown; capacity?: unknown }) {
	const s = await sectionRow(sectionId);
	await access(user, s.org_id, true);
	const ts = now();
	await tx(async () => {
		if (input.name !== undefined) {
			const name = clean(input.name, 60);
			if (!name) throw badRequest('Section name is required');
			await run('UPDATE venue_sections SET name = ? WHERE id = ?', name, sectionId);
		}
		if (input.color !== undefined) await run('UPDATE venue_sections SET color = ? WHERE id = ?', color(input.color), sectionId);
		if (input.points !== undefined) await run('UPDATE venue_sections SET shape = ? WHERE id = ?', JSON.stringify(points(input.points)), sectionId);
		let kind = s.kind;
		if (input.kind !== undefined && input.kind !== s.kind) {
			if (input.kind !== 'ga' && input.kind !== 'reserved') throw badRequest('kind must be reserved or ga');
			kind = input.kind;
			// Turning reserved seating into general admission drops its seats.
			if (kind === 'ga') {
				if (await get("SELECT 1 FROM ticket_items WHERE section_id = ? AND seat_id IS NOT NULL AND status IN ('held','sold','refunded')", sectionId)) throw badRequest('Seats in this section have tickets, so it can’t become general admission.');
				await run('UPDATE ticket_items SET seat_id = NULL WHERE section_id = ? AND seat_id IS NOT NULL', sectionId);
				await run('DELETE FROM venue_seats WHERE section_id = ?', sectionId);
			}
			await run('UPDATE venue_sections SET kind = ?, capacity = ? WHERE id = ?', kind, kind === 'ga' ? capacity(input.capacity) : null, sectionId);
		} else if (input.capacity !== undefined && kind === 'ga') {
			await run('UPDATE venue_sections SET capacity = ? WHERE id = ?', capacity(input.capacity), sectionId);
		}
		await run('UPDATE venue_sections SET updated_at = ? WHERE id = ?', ts, sectionId);
		await touch(s.venue_id);
	});
	return venueDetail(user, s.venue_id);
}

export async function deleteSection(user: SessionUser, sectionId: string) {
	const s = await sectionRow(sectionId);
	await access(user, s.org_id, true);
	if (await get("SELECT 1 FROM ticket_items WHERE section_id = ? AND status IN ('held','sold','refunded')", sectionId)) throw badRequest('Tickets were sold in this section, so it stays for the records. Stop selling it from the event’s prices instead.');
	await run('DELETE FROM ticket_items WHERE section_id = ?', sectionId);
	await run('DELETE FROM venue_sections WHERE id = ?', sectionId);
	await touch(s.venue_id);
	return venueDetail(user, s.venue_id);
}

// ---------- Seats ----------

const label = (s: unknown) => (typeof s === 'string' || typeof s === 'number' ? String(s).trim().slice(0, 8) : '');

/**
 * Replace a reserved section's seats. Seats are matched by row and seat label,
 * so a seat that's only moved or renumbered elsewhere keeps its id (tickets
 * sold for it stay attached).
 */
export async function setSeats(user: SessionUser, sectionId: string, input: unknown) {
	const s = await sectionRow(sectionId);
	await access(user, s.org_id, true);
	if (s.kind !== 'reserved') throw badRequest('General admission sections have no seats');
	if (!Array.isArray(input)) throw badRequest('seats must be a list');
	if (input.length > MAX_SEATS_PER_SECTION) throw badRequest(`A section can hold at most ${MAX_SEATS_PER_SECTION} seats`);
	const seen = new Set<string>();
	const seats = input.map((raw: Record<string, unknown>) => {
		const row = label(raw?.row);
		const seat = label(raw?.seat);
		const x = Number(raw?.x);
		const y = Number(raw?.y);
		if (!row || !seat) throw badRequest('Every seat needs a row and a seat number');
		if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) throw badRequest('Seat positions are fractions between 0 and 1');
		const key = `${row}\u0000${seat}`;
		if (seen.has(key)) throw badRequest(`Row ${row} has seat ${seat} twice`);
		seen.add(key);
		return { row, seat, x: Math.round(x * 1e5) / 1e5, y: Math.round(y * 1e5) / 1e5, accessible: raw?.accessible ? 1 : 0 };
	});
	const others = Number((await get<{ n: number }>('SELECT COUNT(*) n FROM venue_seats WHERE venue_id = ? AND section_id <> ?', s.venue_id, sectionId))!.n);
	if (others + seats.length > MAX_SEATS_PER_VENUE) throw badRequest(`A venue can hold at most ${MAX_SEATS_PER_VENUE} seats`);
	await tx(async () => {
		const existing = await all<{ id: string; row_label: string; seat_label: string }>('SELECT id, row_label, seat_label FROM venue_seats WHERE section_id = ?', sectionId);
		const byKey = new Map(existing.map((e) => [`${e.row_label}\u0000${e.seat_label}`, e.id]));
		const gone = existing.filter((e) => !seen.has(`${e.row_label}\u0000${e.seat_label}`)).map((e) => e.id);
		// A seat someone has a ticket for can't be removed from the chart.
		if (gone.length && (await get(`SELECT 1 FROM ticket_items WHERE seat_id IN (${inList(gone)}) AND status IN ('held','sold','refunded')`, ...gone))) throw badRequest('Some of the seats you removed have tickets. Keep them in the chart.');
		if (gone.length) await run(`UPDATE ticket_items SET seat_id = NULL WHERE seat_id IN (${inList(gone)})`, ...gone);
		for (let i = 0; i < gone.length; i += 500) {
			const chunk = gone.slice(i, i + 500);
			await run(`DELETE FROM venue_seats WHERE id IN (${inList(chunk)})`, ...chunk);
		}
		const updates: (string | number)[][] = [];
		const inserts: (string | number)[][] = [];
		for (const [i, seat] of seats.entries()) {
			const known = byKey.get(`${seat.row}\u0000${seat.seat}`);
			if (known) updates.push([known, seat.x, seat.y, seat.accessible, i]);
			else inserts.push([id('seat'), s.venue_id, sectionId, seat.row, seat.seat, seat.x, seat.y, seat.accessible, i]);
		}
		// In batches: a full section is thousands of seats.
		for (let i = 0; i < updates.length; i += 400) {
			const chunk = updates.slice(i, i + 400);
			await run(
				`UPDATE venue_seats s SET x = v.x, y = v.y, accessible = v.a, sort = v.o
				 FROM (VALUES ${chunk.map(() => '(?::text, ?::real, ?::real, ?::int, ?::int)').join(',')}) AS v(id, x, y, a, o) WHERE s.id = v.id`,
				...chunk.flat()
			);
		}
		for (let i = 0; i < inserts.length; i += 400) {
			const chunk = inserts.slice(i, i + 400);
			await run(
				`INSERT INTO venue_seats (id, venue_id, section_id, row_label, seat_label, x, y, accessible, sort) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(',')}`,
				...chunk.flat()
			);
		}
		await touch(s.venue_id);
	});
	return venueDetail(user, s.venue_id);
}

// ---------- Somos Sports staff: every venue, and tools for building charts ----------

export async function allVenues(user: SessionUser) {
	requireStaff(user);
	const rows = await all<{ id: string; org_id: string; org_name: string; name: string; image_at: string | null; sections: number; seats: number; ga: number; updated_at: string; events: number }>(
		`SELECT v.id, v.org_id, o.name org_name, v.name, v.image_at, v.updated_at,
		   (SELECT COUNT(*) FROM venue_sections s WHERE s.venue_id = v.id) sections,
		   (SELECT COUNT(*) FROM venue_seats x WHERE x.venue_id = v.id) seats,
		   (SELECT COALESCE(SUM(capacity), 0) FROM venue_sections s WHERE s.venue_id = v.id AND s.kind = 'ga') ga,
		   (SELECT COUNT(*) FROM ticket_events e WHERE e.venue_id = v.id) events
		 FROM venues v JOIN organizations o ON o.id = v.org_id ORDER BY v.updated_at DESC`
	);
	return rows.map((r) => ({
		id: r.id,
		orgId: r.org_id,
		orgName: r.org_name,
		name: r.name,
		hasChart: !!r.image_at,
		sectionCount: Number(r.sections),
		seatCount: Number(r.seats),
		capacity: Number(r.seats) + Number(r.ga),
		eventCount: Number(r.events),
		updatedAt: r.updated_at
	}));
}

/** Organizations, to start a venue for one. */
export async function venueOrgs(user: SessionUser) {
	requireStaff(user);
	return all<{ id: string; name: string }>('SELECT id, name FROM organizations ORDER BY name');
}

const SHIFT = (p: ChartPoint, dx: number, dy: number): ChartPoint => [Math.min(1, Math.max(0, p[0] + dx)), Math.min(1, Math.max(0, p[1] + dy))];

/** A copy of a section beside it (shape and seats moved by dx, dy), named "… copy". */
export async function duplicateSection(user: SessionUser, sectionId: string, input: { dx?: unknown; dy?: unknown; name?: unknown }) {
	const s = await sectionRow(sectionId);
	await access(user, s.org_id, true);
	const src = (await get<{ name: string; kind: string; shape: string; color: string; capacity: number | null; sort: number }>('SELECT name, kind, shape, color, capacity, sort FROM venue_sections WHERE id = ?', sectionId))!;
	const dx = Number(input.dx) || 0;
	const dy = Number(input.dy) || 0;
	if (Math.abs(dx) > 1 || Math.abs(dy) > 1) throw badRequest('Move it by a fraction of the chart (between -1 and 1)');
	const seats = await all<{ row_label: string; seat_label: string; x: number; y: number; accessible: number; sort: number }>('SELECT row_label, seat_label, x, y, accessible, sort FROM venue_seats WHERE section_id = ? ORDER BY sort', sectionId);
	const others = Number((await get<{ n: number }>('SELECT COUNT(*) n FROM venue_seats WHERE venue_id = ?', s.venue_id))!.n);
	if (others + seats.length > MAX_SEATS_PER_VENUE) throw badRequest(`A venue can hold at most ${MAX_SEATS_PER_VENUE} seats`);
	const nid = id('sec');
	const ts = now();
	await tx(async () => {
		const shape = (JSON.parse(src.shape) as ChartPoint[]).map((p) => SHIFT(p, dx, dy));
		await run(
			'INSERT INTO venue_sections (id, venue_id, name, kind, shape, color, capacity, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
			nid, s.venue_id, (clean(input.name, 60) || `${src.name} copy`), src.kind, JSON.stringify(shape), src.color, src.capacity, Number(src.sort) + 1, ts, ts
		);
		await copySeats(s.venue_id, nid, seats, dx, dy);
		await touch(s.venue_id);
	});
	return venueDetail(user, s.venue_id);
}

async function copySeats(venueId: string, sectionId: string, seats: { row_label: string; seat_label: string; x: number; y: number; accessible: number; sort: number }[], dx = 0, dy = 0) {
	for (let i = 0; i < seats.length; i += 400) {
		const chunk = seats.slice(i, i + 400);
		await run(
			`INSERT INTO venue_seats (id, venue_id, section_id, row_label, seat_label, x, y, accessible, sort) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(',')}`,
			...chunk.flatMap((x) => {
				const [nx, ny] = SHIFT([Number(x.x), Number(x.y)], dx, dy);
				return [id('seat'), venueId, sectionId, x.row_label, x.seat_label, nx, ny, x.accessible, x.sort];
			})
		);
	}
}

/**
 * Copy another venue's chart (image, sections and seats) into this one, for a facility built like
 * one already charted. Only into a venue with no sections yet, so nothing sold is touched.
 */
export async function copyLayout(user: SessionUser, venueId: string, fromVenueId: unknown) {
	const v = await venueRow(venueId);
	await access(user, v.org_id, true);
	const fromId = typeof fromVenueId === 'string' ? fromVenueId : '';
	const from = await venueRow(fromId);
	await access(user, from.org_id, false);
	if (from.id === v.id) throw badRequest('Choose a different venue to copy from');
	if (await get('SELECT 1 FROM venue_sections WHERE venue_id = ?', venueId)) throw badRequest('This venue already has sections. Copy into a venue with an empty chart.');
	const sections = await all<{ id: string; name: string; kind: string; shape: string; color: string; capacity: number | null; sort: number }>('SELECT id, name, kind, shape, color, capacity, sort FROM venue_sections WHERE venue_id = ? ORDER BY sort', fromId);
	await tx(async () => {
		await run('UPDATE venues SET image = (SELECT image FROM venues WHERE id = ?), image_width = ?, image_height = ?, image_at = ? WHERE id = ?', fromId, from.image_width, from.image_height, from.image_at ? now() : null, venueId);
		const ts = now();
		for (const s of sections) {
			const nid = id('sec');
			await run('INSERT INTO venue_sections (id, venue_id, name, kind, shape, color, capacity, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', nid, venueId, s.name, s.kind, s.shape, s.color, s.capacity, s.sort, ts, ts);
			await copySeats(venueId, nid, await all('SELECT row_label, seat_label, x, y, accessible, sort FROM venue_seats WHERE section_id = ? ORDER BY sort', s.id));
		}
		await touch(venueId);
	});
	if (isOps(user)) await staffAudit(user, 'ops.venue', { kind: 'venue', id: venueId }, { copiedFrom: fromId });
	return venueDetail(user, venueId);
}

/**
 * Seats from a spreadsheet: one per line, `row,seat,x,y[,accessible]`, with x and y as fractions
 * (0..1) of the chart or as pixels of its image. A heading line is skipped.
 */
export function parseSeatCsv(text: string, image: { width: number | null; height: number | null }) {
	const out: { row: string; seat: string; x: number; y: number; accessible: boolean }[] = [];
	const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
	for (const [i, line] of lines.entries()) {
		const cells = line.split(/[,\t;]/).map((c) => c.trim().replace(/^"|"$/g, ''));
		if (i === 0 && /row/i.test(cells[0] ?? '')) continue;
		const [row, seat, xs, ys, acc] = cells;
		let x = Number(xs);
		let y = Number(ys);
		if (!row || !seat || !Number.isFinite(x) || !Number.isFinite(y)) throw badRequest(`Line ${i + 1}: expected row, seat, x, y`);
		if (x > 1 || y > 1) {
			if (!image.width || !image.height) throw badRequest(`Line ${i + 1}: positions in pixels need the chart image uploaded first`);
			x /= image.width;
			y /= image.height;
		}
		out.push({ row, seat, x, y, accessible: /^(1|y|yes|true|x|♿)$/i.test(acc ?? '') });
	}
	return out;
}

export async function importSeatCsv(user: SessionUser, sectionId: string, input: { csv?: unknown; mode?: unknown }) {
	const s = await sectionRow(sectionId);
	await access(user, s.org_id, true);
	if (typeof input.csv !== 'string' || !input.csv.trim()) throw badRequest('Paste the seats, one per line: row, seat, x, y');
	const v = await venueRow(s.venue_id);
	const seats = parseSeatCsv(input.csv, { width: v.image_width, height: v.image_height });
	// Add to what's there (default) or replace it.
	const keep =
		input.mode === 'replace'
			? []
			: (await all<{ row_label: string; seat_label: string; x: number; y: number; accessible: number }>('SELECT row_label, seat_label, x, y, accessible FROM venue_seats WHERE section_id = ? ORDER BY sort', sectionId)).map((x) => ({
					row: x.row_label, seat: x.seat_label, x: Number(x.x), y: Number(x.y), accessible: !!x.accessible
				}));
	const merged = new Map(keep.map((x) => [`${x.row}\u0000${x.seat}`, x]));
	for (const x of seats) merged.set(`${x.row}\u0000${x.seat}`, x);
	return setSeats(user, sectionId, [...merged.values()]);
}
