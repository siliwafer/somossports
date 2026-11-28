/**
 * Trips (hotel, rooming list, flights, chaperones) and scouts at events.
 *
 * A trip belongs to a team and covers one or more of its events. Staff
 * edit it; everyone on the team sees it. Families see first names and last
 * initials in the rooming list and on flights, like the RSVP list.
 */
import { tl, t, t as tt } from './locale.ts';
import { all, get, run, now, id, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { ApiError, badRequest, forbidden, notFound } from './errors.ts';
import { canManageSchedule, requireScheduleManager, requireTeamAccess } from './policy.ts';
import { notify, teamAudience } from './notify.ts';
import { requireEvent, titleText } from './events.ts';
import { myPlayerIds, guardianIdsForPlayer, teamStaffRole } from './policy.ts';
import { geocode, roughMinutes } from './travel.ts';
import { createTeamCharge, money } from './payments.ts';
import { rosterPdf, parseFields } from './rosterpdf.ts';
import { sendEmail, rosterEmail } from './email.ts';
import type { ItineraryItem, Scout, Trip, TripChaperone, TripCheckin, TripFlight, TripRoom } from '../types.ts';

interface TripRow {
	id: string;
	team_id: string;
	title: string;
	notes: string | null;
	hotel_name: string | null;
	hotel_address: string | null;
	hotel_phone: string | null;
	check_in: string | null;
	check_out: string | null;
	rooms: string;
	flights: string;
	chaperones: string;
	checklist: string;
	charge_id: string | null;
	hotel_lat: number | null;
	hotel_lng: number | null;
	hotel_geocoded_at: string | null;
	updated_at: string;
}

const parse = <T>(s: string): T[] => {
	try {
		const v = JSON.parse(s);
		return Array.isArray(v) ? v : [];
	} catch {
		return [];
	}
};

async function tripDto(user: SessionUser, t: TripRow): Promise<Trip> {
	const staff = await canManageSchedule(user, t.team_id);
	const roster = await all<{ id: string; first_name: string; last_name: string }>(
		'SELECT p.id, p.first_name, p.last_name FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ? ORDER BY p.first_name',
		t.team_id
	);
	const names = new Map(roster.map((p) => [p.id, staff ? `${p.first_name} ${p.last_name}` : `${p.first_name} ${p.last_name.charAt(0)}.`]));
	const people = (ids: string[]) => ids.filter((i) => names.has(i)).map((i) => ({ playerId: i, name: names.get(i)! }));
	const events = await all<{ id: string; starts_at: string; arrive_at: string | null; ends_at: string; type: string; title: string | null; opponent: string | null; location_name: string | null; address: string | null; lat: number | null; lng: number | null }>(
		'SELECT id, starts_at, arrive_at, ends_at, type, title, opponent, location_name, address, lat, lng FROM events WHERE trip_id = ? ORDER BY starts_at',
		t.id
	);
	const rooms = parse<{ playerIds?: string[] }>(t.rooms);
	const flights = parse<{ everyone?: boolean; playerIds?: string[] }>(t.flights);
	// Who's going: everyone if a flight is for the whole team (or nothing's assigned), else the rooms and flights.
	const assigned = new Set([...rooms.flatMap((r) => r.playerIds ?? []), ...flights.flatMap((f) => f.playerIds ?? [])]);
	const travelerIds = flights.some((f) => f.everyone) || !assigned.size ? [...names.keys()] : [...names.keys()].filter((i) => assigned.has(i));
	const mine = new Set(await myPlayerIds(user));
	const checklist = parse<{ id: string; label: string }>(t.checklist);
	const checks = await all<{ item_id: string; player_id: string }>('SELECT item_id, player_id FROM trip_checks WHERE trip_id = ?', t.id);
	const checkins = await all<{ player_id: string; stage: TripCheckin['stage']; at: string }>('SELECT player_id, stage, at FROM trip_checkins WHERE trip_id = ? ORDER BY at', t.id);
	return {
		id: t.id,
		teamId: t.team_id,
		title: t.title,
		notes: t.notes,
		hotel: t.hotel_name || t.hotel_address ? { name: t.hotel_name, address: t.hotel_address, phone: t.hotel_phone, checkIn: t.check_in, checkOut: t.check_out } : null,
		rooms: parse<TripRoom & { playerIds: string[] }>(t.rooms).map((r) => ({ id: r.id, name: r.name, chaperone: r.chaperone ?? null, playerIds: r.playerIds ?? [], people: people(r.playerIds ?? []) })),
		flights: parse<TripFlight & { playerIds: string[] }>(t.flights).map((f) => ({
			id: f.id,
			airline: f.airline ?? null,
			number: f.number ?? null,
			from: f.from ?? null,
			to: f.to ?? null,
			departsAt: f.departsAt ?? null,
			arrivesAt: f.arrivesAt ?? null,
			notes: f.notes ?? null,
			everyone: !!f.everyone,
			playerIds: f.playerIds ?? [],
			people: f.everyone ? [] : people(f.playerIds ?? [])
		})),
		chaperones: parse<TripChaperone>(t.chaperones).map((c) => ({ name: c.name, phone: c.phone ?? null, role: c.role ?? null })),
		eventIds: events.map((e) => e.id),
		events: events.map((e) => ({ id: e.id, startsAt: e.starts_at, label: e.opponent ? tt('vs. {0}', [e.opponent]) : e.title ?? tt(e.type.charAt(0).toUpperCase() + e.type.slice(1)) })),
		roster: [...names.entries()].map(([playerId, name]) => ({ playerId, name })),
		travelers: people(travelerIds),
		checklist: checklist.map((c) => ({
			id: c.id,
			label: tt(c.label),
			done: checks.filter((x) => x.item_id === c.id && travelerIds.includes(x.player_id)).length,
			mine: travelerIds.filter((p) => mine.has(p)).map((p) => ({ playerId: p, name: names.get(p)!, checked: checks.some((x) => x.item_id === c.id && x.player_id === p) }))
		})),
		checkins: checkins.filter((c) => names.has(c.player_id)).map((c) => ({ playerId: c.player_id, name: names.get(c.player_id)!, stage: c.stage, at: c.at })),
		chargeId: t.charge_id,
		itinerary: await itinerary(t, events),
		canEdit: staff,
		updatedAt: t.updated_at
	};
}

export async function teamTrips(user: SessionUser, teamId: string): Promise<Trip[]> {
	await requireTeamAccess(user, teamId);
	const rows = await all<TripRow>(
		`SELECT t.* FROM trips t LEFT JOIN (SELECT trip_id, MIN(starts_at) s FROM events GROUP BY trip_id) e ON e.trip_id = t.id
		 WHERE t.team_id = ? ORDER BY COALESCE(e.s, t.check_in, t.created_at) DESC`,
		teamId
	);
	return Promise.all(rows.map((r) => tripDto(user, r)));
}

async function requireTrip(user: SessionUser, tripId: string) {
	const t = await get<TripRow>('SELECT * FROM trips WHERE id = ?', tripId);
	if (!t) throw notFound('Trip not found');
	await requireTeamAccess(user, t.team_id);
	return t;
}

export async function getTrip(user: SessionUser, tripId: string) {
	return tripDto(user, await requireTrip(user, tripId));
}

/** The trip an event is part of, if any. */
export async function tripForEvent(user: SessionUser, eventId: string): Promise<Trip | null> {
	const e = await get<{ trip_id: string | null; team_id: string }>('SELECT trip_id, team_id FROM events WHERE id = ?', eventId);
	if (!e?.trip_id) return null;
	const t = await get<TripRow>('SELECT * FROM trips WHERE id = ?', e.trip_id);
	return t ? tripDto(user, t) : null;
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const when = (v: unknown) => {
	const s = str(v, 40);
	if (!s) return null;
	if (Number.isNaN(Date.parse(s))) throw badRequest(`${s} isn’t a date and time`);
	return new Date(s).toISOString();
};
const ids = (v: unknown, allowed: Set<string>) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && allowed.has(x)))] : []);

async function clean(teamId: string, body: Record<string, any>) {
	const title = str(body.title, 120);
	if (!title) throw badRequest('Give the trip a name');
	const roster = new Set((await all<{ player_id: string }>('SELECT player_id FROM roster WHERE team_id = ?', teamId)).map((r) => r.player_id));
	const hotel = body.hotel && typeof body.hotel === 'object' ? body.hotel : {};
	const rooms = (Array.isArray(body.rooms) ? body.rooms : []).slice(0, 60).map((r: any) => ({
		id: str(r?.id, 40) ?? id('room'),
		name: str(r?.name, 60) ?? 'Room',
		chaperone: str(r?.chaperone, 80),
		playerIds: ids(r?.playerIds, roster)
	}));
	const flights = (Array.isArray(body.flights) ? body.flights : []).slice(0, 20).map((f: any) => ({
		id: str(f?.id, 40) ?? id('flt'),
		airline: str(f?.airline, 60),
		number: str(f?.number, 20),
		from: str(f?.from, 60),
		to: str(f?.to, 60),
		departsAt: when(f?.departsAt),
		arrivesAt: when(f?.arrivesAt),
		notes: str(f?.notes, 300),
		everyone: !!f?.everyone,
		playerIds: f?.everyone ? [] : ids(f?.playerIds, roster)
	}));
	const chaperones = (Array.isArray(body.chaperones) ? body.chaperones : []).slice(0, 30)
		.map((c: any) => ({ name: str(c?.name, 80), phone: str(c?.phone, 40), role: str(c?.role, 60) }))
		.filter((c: { name: string | null }) => c.name);
	return {
		title,
		notes: str(body.notes, 2000),
		hotel_name: str(hotel.name, 120),
		hotel_address: str(hotel.address, 300),
		hotel_phone: str(hotel.phone, 40),
		check_in: when(hotel.checkIn),
		check_out: when(hotel.checkOut),
		rooms: JSON.stringify(rooms),
		flights: JSON.stringify(flights),
		chaperones: JSON.stringify(chaperones),
		checklist: JSON.stringify(
			(Array.isArray(body.checklist) ? body.checklist : []).slice(0, 40)
				.map((c: any) => ({ id: str(c?.id, 40) ?? id('itm'), label: str(c?.label, 80) }))
				.filter((c: { label: string | null }) => c.label)
		),
		eventIds: Array.isArray(body.eventIds) ? body.eventIds.filter((x: unknown): x is string => typeof x === 'string') : null
	};
}

async function linkEvents(teamId: string, tripId: string, eventIds: string[] | null) {
	if (eventIds === null) return;
	const valid = eventIds.length
		? (await all<{ id: string }>(`SELECT id FROM events WHERE team_id = ? AND id IN (${inList(eventIds)})`, teamId, ...eventIds)).map((r) => r.id)
		: [];
	await run(`UPDATE events SET trip_id = NULL WHERE trip_id = ?${valid.length ? ` AND id NOT IN (${inList(valid)})` : ''}`, tripId, ...valid);
	if (valid.length) await run(`UPDATE events SET trip_id = ? WHERE id IN (${inList(valid)})`, tripId, ...valid);
}

export async function createTrip(user: SessionUser, teamId: string, body: Record<string, any>) {
	await requireScheduleManager(user, teamId);
	const c = await clean(teamId, { ...body, checklist: body.checklist ?? defaultChecklist() });
	const tripId = id('trip');
	const ts = now();
	await run(
		`INSERT INTO trips (id, team_id, title, notes, hotel_name, hotel_address, hotel_phone, check_in, check_out, rooms, flights, chaperones, checklist, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		tripId, teamId, c.title, c.notes, c.hotel_name, c.hotel_address, c.hotel_phone, c.check_in, c.check_out, c.rooms, c.flights, c.chaperones, c.checklist, user.id, ts, ts
	);
	await linkEvents(teamId, tripId, c.eventIds);
	const team = await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId);
	await notify(await teamAudience(teamId), { kind: 'trip', title: tl("{0}: travel plans posted", [team?.name]), body: tl("{0}: hotel, rooms and flights are in the app.", [c.title]), eventId: c.eventIds?.[0] }, { except: user.id });
	return getTrip(user, tripId);
}

export async function updateTrip(user: SessionUser, tripId: string, body: Record<string, any>) {
	const t = await requireTrip(user, tripId);
	await requireScheduleManager(user, t.team_id);
	const cur = await tripDto(user, t);
	const c = await clean(t.team_id, { ...cur, ...body, hotel: body.hotel ?? cur.hotel ?? {} });
	await run(
		`UPDATE trips SET title = ?, notes = ?, hotel_name = ?, hotel_address = ?, hotel_phone = ?, check_in = ?, check_out = ?, rooms = ?, flights = ?, chaperones = ?, checklist = ?, updated_at = ?,
		   hotel_lat = CASE WHEN hotel_address IS DISTINCT FROM ? THEN NULL ELSE hotel_lat END,
		   hotel_lng = CASE WHEN hotel_address IS DISTINCT FROM ? THEN NULL ELSE hotel_lng END,
		   hotel_geocoded_at = CASE WHEN hotel_address IS DISTINCT FROM ? THEN NULL ELSE hotel_geocoded_at END
		 WHERE id = ?`,
		c.title, c.notes, c.hotel_name, c.hotel_address, c.hotel_phone, c.check_in, c.check_out, c.rooms, c.flights, c.chaperones, c.checklist, now(),
		c.hotel_address, c.hotel_address, c.hotel_address, tripId
	);
	if (Array.isArray(body.eventIds)) await linkEvents(t.team_id, tripId, c.eventIds);
	if (body.notify) {
		const team = await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', t.team_id);
		await notify(await teamAudience(t.team_id), { kind: 'trip', title: tl("{0}: travel plans updated", [team?.name]), body: tl("{0} changed. Check the hotel, rooms and flights.", [c.title]) }, { except: user.id });
	}
	return getTrip(user, tripId);
}

export async function deleteTrip(user: SessionUser, tripId: string) {
	const t = await requireTrip(user, tripId);
	await requireScheduleManager(user, t.team_id);
	await run('DELETE FROM trips WHERE id = ?', tripId);
}

// ---------- Scouts ----------

interface ScoutRow { id: string; event_id: string; name: string; organization: string | null; title: string | null; email: string | null; notes: string | null; created_at: string }

const scoutDto = (s: ScoutRow): Scout => ({ id: s.id, eventId: s.event_id, name: s.name, organization: s.organization, title: s.title, email: s.email, notes: s.notes });

export async function eventScouts(user: SessionUser, eventId: string): Promise<{ scouts: Scout[]; canEdit: boolean }> {
	const e = await requireEvent(user, eventId);
	const rows = await all<ScoutRow>('SELECT * FROM event_scouts WHERE event_id = ? ORDER BY organization NULLS LAST, name', eventId);
	return { scouts: rows.map(scoutDto), canEdit: await canManageSchedule(user, e.team_id) };
}

export async function addScout(user: SessionUser, eventId: string, body: Record<string, unknown>) {
	const e = await requireEvent(user, eventId);
	await requireScheduleManager(user, e.team_id);
	const name = str(body.name, 100);
	if (!name) throw badRequest('Add the scout’s name');
	const email = str(body.email, 200);
	if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('That email doesn’t look right');
	const scoutId = id('sct');
	await run(
		'INSERT INTO event_scouts (id, event_id, name, organization, title, email, notes, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
		scoutId, eventId, name, str(body.organization, 120), str(body.title, 80), email, str(body.notes, 500), user.id, now()
	);
	const count = (await get<{ n: number }>('SELECT COUNT(*)::int n FROM event_scouts WHERE event_id = ?', eventId))!.n;
	if (count === 1 && Date.parse(e.ends_at) > Date.now()) {
		await notify(await teamAudience(e.team_id), { kind: 'scout', title: tl("Scouts are coming"), body: tl("{0} will be at {1}.", [str(body.organization, 120) ?? name, e.title ?? e.opponent ?? titleText(e)]), eventId }, { except: user.id });
	}
	return eventScouts(user, eventId);
}

export async function removeScout(user: SessionUser, scoutId: string) {
	const s = await get<ScoutRow>('SELECT * FROM event_scouts WHERE id = ?', scoutId);
	if (!s) throw notFound('Scout not found');
	const e = await requireEvent(user, s.event_id);
	await requireScheduleManager(user, e.team_id);
	await run('DELETE FROM event_scouts WHERE id = ?', scoutId);
}

// ---------- Weekend itinerary ----------

const DEFAULT_CHECKLIST = ['Both uniforms', 'Cleats or shoes', 'Shin guards', 'Water bottle', 'Photo ID', 'Medical form', 'Phone charger'];
export const defaultChecklist = () => DEFAULT_CHECKLIST.map((label) => ({ id: id('itm'), label }));

type EvRow = { id: string; starts_at: string; arrive_at: string | null; ends_at: string; type: string; title: string | null; opponent: string | null; location_name: string | null; address: string | null; lat: number | null; lng: number | null };

/** Flights, hotel and games in time order, with drive time from the hotel and when to leave for each game. */
async function itinerary(t: TripRow, events: EvRow[]): Promise<ItineraryItem[]> {
	let hotel = t.hotel_lat != null && t.hotel_lng != null ? { lat: Number(t.hotel_lat), lng: Number(t.hotel_lng) } : null;
	if (!hotel && t.hotel_address && !t.hotel_geocoded_at && process.env.NODE_ENV !== 'test' && !process.env.SOMOSSPORTS_NO_GEOCODE) {
		hotel = await geocode(t.hotel_address);
		await run('UPDATE trips SET hotel_lat = ?, hotel_lng = ?, hotel_geocoded_at = ? WHERE id = ?', hotel?.lat ?? null, hotel?.lng ?? null, now(), t.id);
	}
	const items: ItineraryItem[] = [];
	for (const f of parse<{ id: string; airline?: string; number?: string; from?: string; to?: string; departsAt?: string; arrivesAt?: string }>(t.flights)) {
		const name = [f.airline, f.number].filter(Boolean).join(' ') || tt('Flight');
		if (f.departsAt) items.push({ kind: 'depart', at: f.departsAt, title: tt('{0} departs {1}', [name, f.from ?? '']).trim(), detail: f.to ? tt('to {0}', [f.to]) : null, eventId: null, driveMinutes: null, leaveAt: null });
		if (f.arrivesAt) items.push({ kind: 'land', at: f.arrivesAt, title: tt('{0} lands {1}', [name, f.to ?? '']).trim(), detail: null, eventId: null, driveMinutes: null, leaveAt: null });
	}
	if (t.check_in) items.push({ kind: 'checkin', at: t.check_in, title: tt('Check in: {0}', [t.hotel_name ?? tt('hotel')]), detail: t.hotel_address, eventId: null, driveMinutes: null, leaveAt: null });
	if (t.check_out) items.push({ kind: 'checkout', at: t.check_out, title: tt('Check out: {0}', [t.hotel_name ?? tt('hotel')]), detail: null, eventId: null, driveMinutes: null, leaveAt: null });
	for (const e of events) {
		const drive = hotel && e.lat != null && e.lng != null ? roughMinutes(hotel, { lat: Number(e.lat), lng: Number(e.lng) }) : null;
		const arrive = e.arrive_at ?? e.starts_at;
		items.push({
			kind: 'event',
			at: e.starts_at,
			title: e.opponent ? tt('vs. {0}', [e.opponent]) : e.title ?? tt(e.type.charAt(0).toUpperCase() + e.type.slice(1)),
			detail: e.location_name ?? e.address,
			eventId: e.id,
			driveMinutes: drive,
			leaveAt: drive != null ? new Date(Date.parse(arrive) - drive * 60_000).toISOString() : null
		});
	}
	return items.sort((a, b) => a.at.localeCompare(b.at));
}

// ---------- Packing list ----------

/** A family ticks an item off for their own player (staff can for anyone). */
export async function setCheck(user: SessionUser, tripId: string, body: { itemId?: unknown; playerId?: unknown; checked?: unknown }) {
	const t = await requireTrip(user, tripId);
	const itemId = String(body.itemId ?? '');
	const playerId = String(body.playerId ?? '');
	if (!parse<{ id: string }>(t.checklist).some((c) => c.id === itemId)) throw notFound('Item not found');
	const staff = await canManageSchedule(user, t.team_id);
	if (!staff && !(await myPlayerIds(user)).includes(playerId)) throw notFound('Player not found');
	if (body.checked) await run('INSERT INTO trip_checks (trip_id, item_id, player_id, checked_by, checked_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', tripId, itemId, playerId, user.id, now());
	else await run('DELETE FROM trip_checks WHERE trip_id = ? AND item_id = ? AND player_id = ?', tripId, itemId, playerId);
	return getTrip(user, tripId);
}

// ---------- Costs ----------

/** Charge the trip's travelers: a per-player amount, or a total split across their families. */
export async function chargeTrip(user: SessionUser, tripId: string, body: { title?: unknown; amountCents?: unknown; split?: unknown; dueAt?: unknown; note?: unknown }) {
	const t = await requireTrip(user, tripId);
	await requireScheduleManager(user, t.team_id);
	// Once per trip: a second tap (or a retry) must not bill every family again. Deleting the
	// charge from Payments frees the trip to be charged afresh.
	const existing = await get<{ charge_id: string | null }>('SELECT charge_id FROM trips WHERE id = ?', tripId);
	if (existing?.charge_id && (await get('SELECT 1 FROM charges WHERE id = ?', existing.charge_id))) throw new ApiError(409, 'conflict', 'Families were already asked to pay for this trip');
	const dto = await tripDto(user, t);
	const charge = await createTeamCharge(user, t.team_id, {
		kind: body.split ? 'expense' : 'dues',
		title: body.title ?? `${t.title}: travel`,
		amountCents: body.amountCents,
		dueAt: body.dueAt,
		note: body.note ?? 'Hotel, flights and travel for the trip.',
		playerIds: dto.travelers.map((p) => p.playerId)
	});
	await run('UPDATE trips SET charge_id = ? WHERE id = ?', charge.id, tripId);
	return getTrip(user, tripId);
}

// ---------- Check-ins ----------

const STAGE_TEXT: Record<TripCheckin['stage'], string> = { departed: '{0} is on the way', landed: '{0} has landed', hotel: '{0} is at the hotel', home: '{0} is home' };

/** Staff mark travelers (or everyone) as departed, landed, at the hotel or home; their families hear. */
export async function checkIn(user: SessionUser, tripId: string, body: { stage?: unknown; playerIds?: unknown }) {
	const t = await requireTrip(user, tripId);
	await requireScheduleManager(user, t.team_id);
	const stage = body.stage as TripCheckin['stage'];
	if (!(stage in STAGE_TEXT)) throw badRequest('stage must be departed, landed, hotel or home');
	const dto = await tripDto(user, t);
	const travelers = new Map(dto.travelers.map((p) => [p.playerId, p.name]));
	const ids = Array.isArray(body.playerIds) ? body.playerIds.filter((x): x is string => typeof x === 'string' && travelers.has(x)) : [...travelers.keys()];
	if (!ids.length) throw badRequest('Pick who to check in');
	const fresh: string[] = [];
	for (const p of ids) {
		const r = await run('INSERT INTO trip_checkins (trip_id, player_id, stage, by_user, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', tripId, p, stage, user.id, now());
		if (r.changes) fresh.push(p);
	}
	for (const p of fresh) {
		const first = (await get<{ first_name: string }>('SELECT first_name FROM players WHERE id = ?', p))!.first_name;
		await notify(await guardianIdsForPlayer(p), { kind: 'trip', title: tl(STAGE_TEXT[stage], [first]), body: tl("{0}: checked in by {1}.", [t.title, user.name]) }, { except: user.id });
	}
	return getTrip(user, tripId);
}

export async function undoCheckIn(user: SessionUser, tripId: string, playerId: string, stage: string) {
	const t = await requireTrip(user, tripId);
	await requireScheduleManager(user, t.team_id);
	await run('DELETE FROM trip_checkins WHERE trip_id = ? AND player_id = ? AND stage = ?', tripId, playerId, stage);
	return getTrip(user, tripId);
}

// ---------- Roster sheet by email ----------

/** Email the roster PDF to the other team, the tournament desk or the scorer, from the event page. */
export async function emailRoster(user: SessionUser, eventId: string, body: { to?: unknown; fields?: unknown; note?: unknown }) {
	const e = await requireEvent(user, eventId);
	if (!(await teamStaffRole(user.id, e.team_id)) && !(await canManageSchedule(user, e.team_id))) throw forbidden('Only coaches and managers can send the roster');
	const to = (Array.isArray(body.to) ? body.to : String(body.to ?? '').split(/[,;\s]+/)).map((x) => String(x).trim()).filter(Boolean);
	if (!to.length) throw badRequest('Add at least one email address');
	if (to.length > 10) throw badRequest('Up to 10 addresses at a time');
	const bad = to.find((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
	if (bad) throw badRequest(`${bad} doesn’t look like an email address`);
	const note = str(body.note, 300);
	const fields = parseFields(typeof body.fields === 'string' ? body.fields : Array.isArray(body.fields) ? body.fields.join(',') : null);
	const label = `${e.opponent ? `vs. ${e.opponent}` : e.title ?? e.type} on ${new Date(e.starts_at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`;
	const pdf = await rosterPdf(user, e.team_id, fields, { note: note ?? label });
	for (const addr of to) await sendEmail(rosterEmail(addr, e.team_name, label, user.name, note, { filename: pdf.filename, content: pdf.bytes }, user.email));
	return { sent: to.length };
}
