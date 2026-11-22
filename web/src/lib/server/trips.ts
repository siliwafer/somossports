/**
 * Trips (hotel, rooming list, flights, chaperones) and scouts at events.
 *
 * A trip belongs to a team and covers one or more of its events. Staff
 * edit it; everyone on the team sees it. Families see first names and last
 * initials in the rooming list and on flights, like the RSVP list.
 */
import { all, get, run, now, id, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, notFound } from './errors.ts';
import { canManageSchedule, requireScheduleManager, requireTeamAccess } from './policy.ts';
import { notify, teamAudience } from './notify.ts';
import { requireEvent } from './events.ts';
import type { Scout, Trip, TripChaperone, TripFlight, TripRoom } from '../types.ts';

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
	const events = await all<{ id: string; starts_at: string; type: string; title: string | null; opponent: string | null }>(
		'SELECT id, starts_at, type, title, opponent FROM events WHERE trip_id = ? ORDER BY starts_at',
		t.id
	);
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
		events: events.map((e) => ({ id: e.id, startsAt: e.starts_at, label: e.opponent ? `vs. ${e.opponent}` : e.title ?? e.type })),
		roster: [...names.entries()].map(([playerId, name]) => ({ playerId, name })),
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
	const c = await clean(teamId, body);
	const tripId = id('trip');
	const ts = now();
	await run(
		`INSERT INTO trips (id, team_id, title, notes, hotel_name, hotel_address, hotel_phone, check_in, check_out, rooms, flights, chaperones, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		tripId, teamId, c.title, c.notes, c.hotel_name, c.hotel_address, c.hotel_phone, c.check_in, c.check_out, c.rooms, c.flights, c.chaperones, user.id, ts, ts
	);
	await linkEvents(teamId, tripId, c.eventIds);
	const team = await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId);
	await notify(await teamAudience(teamId), { kind: 'trip', title: `${team?.name}: travel plans posted`, body: `${c.title}: hotel, rooms and flights are in the app.`, eventId: c.eventIds?.[0] }, { except: user.id });
	return getTrip(user, tripId);
}

export async function updateTrip(user: SessionUser, tripId: string, body: Record<string, any>) {
	const t = await requireTrip(user, tripId);
	await requireScheduleManager(user, t.team_id);
	const cur = await tripDto(user, t);
	const c = await clean(t.team_id, { ...cur, ...body, hotel: body.hotel ?? cur.hotel ?? {} });
	await run(
		`UPDATE trips SET title = ?, notes = ?, hotel_name = ?, hotel_address = ?, hotel_phone = ?, check_in = ?, check_out = ?, rooms = ?, flights = ?, chaperones = ?, updated_at = ? WHERE id = ?`,
		c.title, c.notes, c.hotel_name, c.hotel_address, c.hotel_phone, c.check_in, c.check_out, c.rooms, c.flights, c.chaperones, now(), tripId
	);
	if (Array.isArray(body.eventIds)) await linkEvents(t.team_id, tripId, c.eventIds);
	if (body.notify) {
		const team = await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', t.team_id);
		await notify(await teamAudience(t.team_id), { kind: 'trip', title: `${team?.name}: travel plans updated`, body: `${c.title} changed. Check the hotel, rooms and flights.` }, { except: user.id });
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
		await notify(await teamAudience(e.team_id), { kind: 'scout', title: 'Scouts are coming', body: `${str(body.organization, 120) ?? name} will be at ${e.title ?? e.opponent ?? 'the ' + e.type}.`, eventId }, { except: user.id });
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
