import { all, get, run, now, id, tx, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import {
	canDrive,
	canManageSchedule,
	canRsvpFor,
	canRsvpForPlayerIn,
	isGuardian,
	myPlayerIds,
	playerRow,
	requireScheduleManager,
	requireTeamAccess,
	teamAccess,
	visibleTeamIds
} from './policy.ts';
import { notify, teamAudience } from './notify.ts';
import { sport } from '../sports.ts';
import { t, tl, withLocale, joined, type Msg } from './locale.ts';
import { dateLocaleFor, type Locale } from '../i18n/core.ts';
import { geocodeLater, homePoint, roughMinutes, TRAVEL_MINUTES } from './travel.ts';
import type { EventDetail, EventType, Ride, RsvpRow, RsvpStatus, TeamEvent } from '../types.ts';

export interface EventRow {
	id: string;
	team_id: string;
	type: EventType;
	title: string | null;
	opponent: string | null;
	home_away: 'home' | 'away' | 'neutral' | null;
	starts_at: string;
	ends_at: string;
	arrive_at: string | null;
	location_name: string | null;
	address: string | null;
	notes: string | null;
	status: 'scheduled' | 'cancelled';
	cancel_reason: string | null;
	sequence: number;
	created_at: string;
	updated_at: string;
	team_name: string;
	team_color: string;
	team_timezone?: string;
	sport: string;
	match_id?: string | null;
	trip_id?: string | null;
	lat?: number | null;
	lng?: number | null;
	geocoded_at?: string | null;
}

const EVENT_SELECT = `SELECT e.*, t.name team_name, t.color team_color, t.timezone team_timezone, t.sport
	FROM events e JOIN teams t ON t.id = e.team_id`;

export type ListScope = 'all' | 'household' | 'player' | 'team' | 'mine';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function joinNames(names: string[]) {
	if (names.length <= 1) return names[0] ?? '';
	return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

/**
 * The calendar title from the proposal: "Mia – Soccer vs. Eagles (Away)".
 * `who` is the kid(s) this copy of the event is for; staff views use the team name.
 */
export function displayTitle(e: Pick<EventRow, 'type' | 'title' | 'opponent' | 'home_away' | 'sport' | 'team_name' | 'status'>, who: string[]) {
	// In the language of whoever asked (see locale.ts): "Mia – Fútbol vs. Eagles (Visitante)".
	const prefix = who.length ? `${joinNames(who)} – ${t(sport(e.sport).label)}` : e.team_name;
	let body: string;
	if (e.type === 'game') {
		const ha = e.home_away === 'away' ? ` (${t('Away')})` : e.home_away === 'home' ? ` (${t('Home')})` : '';
		body = e.opponent ? ` ${t('vs.')} ${e.opponent}${ha}` : e.title ? `: ${e.title}${ha}` : ` ${t(sport(e.sport).game).toLowerCase()}${ha}`;
	} else if (e.type === 'practice') {
		body = e.title ? `: ${e.title}` : ` ${t('practice')}`;
	} else {
		body = `: ${e.title ?? t(cap(e.type))}`;
	}
	const title = `${prefix}${body}`;
	return e.status === 'cancelled' ? `${t('CANCELLED')}: ${title}` : title;
}

export function mapsUrl(address: string | null, locationName: string | null) {
	const q = address ?? locationName;
	return q ? `https://maps.apple.com/?q=${encodeURIComponent(q)}` : null;
}

interface PlayerLite {
	id: string;
	first_name: string;
	color: string;
	household_id: string;
}

/** Which of the user's players are on each team, keyed by team id. */
async function myPlayersByTeam(user: SessionUser) {
	const ids = await myPlayerIds(user);
	const map = new Map<string, PlayerLite[]>();
	if (!ids.length) return map;
	const rows = await all<PlayerLite & { team_id: string }>(
		`SELECT p.id, p.first_name, p.color, p.household_id, r.team_id FROM roster r JOIN players p ON p.id = r.player_id
		 WHERE p.id IN (${inList(ids)}) ORDER BY p.birthdate`,
		...ids
	);
	for (const r of rows) {
		const list = map.get(r.team_id) ?? [];
		list.push(r);
		map.set(r.team_id, list);
	}
	return map;
}

async function staffTeamIds(userId: string) {
	return new Set((await all<{ team_id: string }>('SELECT team_id FROM team_staff WHERE user_id = ?', userId)).map((r) => r.team_id));
}

async function drivingEventIds(userId: string) {
	return new Set((await all<{ event_id: string }>('SELECT event_id FROM rides WHERE driver_id = ?', userId)).map((r) => r.event_id));
}

/** Which of these teams the user can manage the schedule of. */
async function manageableTeams(user: SessionUser, teamIds: Iterable<string>) {
	const out = new Set<string>();
	for (const t of new Set(teamIds)) if (await canManageSchedule(user, t)) out.add(t);
	return out;
}

/** Event start used for overlaps: arrival time if there is one. */
const busyFrom = (e: { arrive_at: string | null; starts_at: string }) => e.arrive_at ?? e.starts_at;

export interface ListOptions {
	from?: string;
	to?: string;
	scope?: ListScope;
	scopeId?: string | null;
	includeCancelled?: boolean;
}

/**
 * Events for a user, each with the user's kids on it, their RSVPs, and
 * overlaps with the rest of the family's schedule flagged.
 */
export async function listEvents(user: SessionUser, opts: ListOptions = {}): Promise<TeamEvent[]> {
	const from = opts.from ?? new Date(Date.now() - 86400_000).toISOString();
	const to = opts.to ?? new Date(Date.now() + 120 * 86400_000).toISOString();
	const scope = opts.scope ?? 'all';

	const byTeam = await myPlayersByTeam(user);
	const staffTeams = await staffTeamIds(user.id);
	const visible = new Set(await visibleTeamIds(user));

	// The family + coaching schedule: used for the "all" view and for conflicts.
	const familyTeams = new Set([...byTeam.keys(), ...staffTeams]);
	let teamIds: string[];
	if (scope === 'team') {
		if (!opts.scopeId || !visible.has(opts.scopeId)) throw notFound('Team not found');
		teamIds = [opts.scopeId];
	} else if (scope === 'player') {
		if (!opts.scopeId || !(await myPlayerIds(user)).includes(opts.scopeId)) throw notFound('Player not found');
		teamIds = [...byTeam.entries()].filter(([, ps]) => ps.some((p) => p.id === opts.scopeId)).map(([t]) => t);
	} else if (scope === 'household') {
		teamIds = [...byTeam.keys()];
	} else {
		teamIds = [...familyTeams];
	}

	const queryTeams = [...new Set([...teamIds, ...familyTeams])];
	if (!queryTeams.length) return [];
	const rows = await all<EventRow>(
		`${EVENT_SELECT} WHERE e.team_id IN (${inList(queryTeams)})
		 AND e.ends_at >= ? AND e.starts_at <= ? ORDER BY e.starts_at`,
		...queryTeams,
		from,
		to
	);

	const driving = await drivingEventIds(user.id);
	const eventIds = rows.map((r) => r.id);
	const rsvps = new Map<string, RsvpStatus>();
	const drivers = new Map<string, string[]>();
	if (eventIds.length) {
		const ph = inList(eventIds);
		for (const r of await all<{ event_id: string; player_id: string; status: RsvpStatus }>(
			`SELECT event_id, player_id, status FROM rsvps WHERE event_id IN (${ph})`,
			...eventIds
		))
			rsvps.set(`${r.event_id}:${r.player_id}`, r.status);
		for (const r of await all<{ event_id: string; name: string }>(
			`SELECT r.event_id, u.name FROM rides r JOIN users u ON u.id = r.driver_id WHERE r.event_id IN (${ph})`,
			...eventIds
		))
			drivers.set(r.event_id, [...(drivers.get(r.event_id) ?? []), r.name]);
	}

	const manageable = await manageableTeams(user, rows.map((r) => r.team_id));
	const dtos = rows.map((e) => toDto(user, e, byTeam.get(e.team_id) ?? [], rsvps, drivers.get(e.id) ?? [], manageable.has(e.team_id)));
	await markTravel(user, rows, dtos);

	// Overlaps across the family schedule (only scheduled events count).
	const active = rows
		.filter((e) => e.status === 'scheduled' && familyTeams.has(e.team_id))
		.sort((x, y) => busyFrom(x).localeCompare(busyFrom(y)));
	const byId = new Map(dtos.map((d) => [d.id, d]));
	for (let i = 0; i < active.length; i++) {
		for (let j = i + 1; j < active.length; j++) {
			const a = active[i];
			const b = active[j];
			if (busyFrom(b) >= a.ends_at) break; // sorted by busy start; nothing later can overlap a
			if (busyFrom(a) < b.ends_at && busyFrom(b) < a.ends_at) {
				const da = byId.get(a.id)!;
				const db = byId.get(b.id)!;
				da.conflicts.push({ eventId: b.id, displayTitle: db.displayTitle });
				db.conflicts.push({ eventId: a.id, displayTitle: da.displayTitle });
			}
		}
	}

	// Games your players were accepted to sub in (other teams' events).
	const mineIds = await myPlayerIds(user);
	const subRows = mineIds.length && scope !== 'team'
		? await all<EventRow & { player_id: string }>(
				`${EVENT_SELECT.replace('SELECT e.*', 'SELECT e.*, o.player_id')}
				 JOIN sub_requests sr ON sr.event_id = e.id JOIN sub_offers o ON o.request_id = sr.id
				 WHERE o.status = 'accepted' AND sr.status <> 'cancelled' AND o.player_id IN (${inList(mineIds)}) AND e.ends_at >= ? AND e.starts_at <= ?`,
				...mineIds,
				from,
				to
			)
		: [];
	const subDtos: TeamEvent[] = [];
	for (const r of subRows) {
		if (scope === 'player' && r.player_id !== opts.scopeId) continue;
		if (byId.has(r.id)) continue;
		const p = await get<PlayerLite>('SELECT id, first_name, color, household_id FROM players WHERE id = ?', r.player_id);
		const existing = subDtos.find((d) => d.id === r.id);
		if (existing && p) {
			existing.players.push({ id: p.id, firstName: p.first_name, color: p.color, rsvp: null, canRsvp: false });
			continue;
		}
		subDtos.push({ ...toDto(user, r, p ? [p] : [], rsvps, [], false), asSub: true });
	}
	await markTravel(user, subRows, subDtos);

	const want = new Set(teamIds);
	return [...dtos.filter((d) => {
		if (!want.has(d.teamId)) return false;
		if (!opts.includeCancelled && d.status === 'cancelled' && scope === 'mine') return false;
		if (scope === 'player') return d.players.some((p) => p.id === opts.scopeId);
		if (scope === 'mine') {
			return staffTeams.has(d.teamId) || driving.has(d.id) || (!!user.playerId && d.players.some((p) => p.id === user.playerId));
		}
		return true;
	}).map((d) => {
		if (scope === 'player') {
			// Single-kid view: the title names only that kid.
			const p = d.players.filter((x) => x.id === opts.scopeId);
			const row = rows.find((r) => r.id === d.id)!;
			return { ...d, players: p, displayTitle: displayTitle(row, p.map((x) => x.firstName)) };
		}
		return d;
	}), ...subDtos].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/** Travel: the team posted a trip for it, or it's over three hours' drive from home. */
async function markTravel(user: SessionUser, rows: EventRow[], dtos: TeamEvent[]) {
	if (!rows.length) return;
	const home = await homePoint(user);
	const byId = new Map(rows.map((r) => [r.id, r]));
	const missing: string[] = [];
	for (const d of dtos) {
		const r = byId.get(d.id);
		if (!r || !home) continue;
		// Only a street address is trusted for this: a venue name alone ("Field 3") can match a place anywhere.
		if (!r.address) continue;
		if (r.lat != null && r.lng != null) {
			d.driveMinutes = roughMinutes(home, { lat: Number(r.lat), lng: Number(r.lng) });
			if (d.driveMinutes > TRAVEL_MINUTES) d.travel = true;
		} else if (!r.geocoded_at && Date.parse(r.ends_at) > Date.now()) missing.push(r.id);
	}
	if (missing.length) geocodeLater(missing);
}

/** Families can reply until the event starts. */
export function rsvpOpen(e: { status: string; starts_at: string }) {
	return e.status === 'scheduled' && Date.parse(e.starts_at) > Date.now();
}

function toDto(
	user: SessionUser,
	e: EventRow,
	players: PlayerLite[],
	rsvps: Map<string, RsvpStatus>,
	drivers: string[],
	canManage: boolean
): TeamEvent {
	return {
		id: e.id,
		teamId: e.team_id,
		teamName: e.team_name,
		teamColor: e.team_color,
		sport: e.sport,
		type: e.type,
		title: e.title,
		opponent: e.opponent,
		homeAway: e.home_away,
		startsAt: e.starts_at,
		endsAt: e.ends_at,
		arriveAt: e.arrive_at,
		locationName: e.location_name,
		address: e.address,
		mapsUrl: mapsUrl(e.address, e.location_name),
		notes: e.notes,
		status: e.status,
		cancelReason: e.cancel_reason ? t(e.cancel_reason) : null,
		displayTitle: displayTitle(e, players.map((p) => p.first_name)),
		players: players.map((p) => ({
			id: p.id,
			firstName: p.first_name,
			color: p.color,
			rsvp: rsvps.get(`${e.id}:${p.id}`) ?? null,
			// Replies close once it starts (or is cancelled): asking "are you going?" mid-game or afterwards makes no sense.
			canRsvp: rsvpOpen(e) && canRsvpForPlayerIn(user, p.id, p.household_id)
		})),
		conflicts: [],
		drivers,
		canManage,
		matchId: e.match_id ?? null,
		tripId: e.trip_id ?? null,
		travel: !!e.trip_id,
		driveMinutes: null,
		updatedAt: e.updated_at
	};
}

export function eventRow(eventId: string) {
	return get<EventRow>(`${EVENT_SELECT} WHERE e.id = ?`, eventId);
}

export async function requireEvent(user: SessionUser, eventId: string) {
	const e = typeof eventId === 'string' ? await eventRow(eventId) : undefined;
	if (!e) throw notFound('Event not found');
	if (!(await teamAccess(user, e.team_id)) && !(await guestAccess(user, e))) throw notFound('Event not found');
	return e;
}

/** Families of players subbing in this game: they hear about changes and cancellations too. */
export async function subAudience(eventId: string): Promise<string[]> {
	return (await all<{ id: string }>(
		`SELECT DISTINCT u.id FROM sub_offers o JOIN sub_requests r ON r.id = o.request_id JOIN players p ON p.id = o.player_id
		 JOIN users u ON u.household_id = p.household_id OR u.player_id = p.id
		 WHERE r.event_id = ? AND o.status = 'accepted' AND r.status <> 'cancelled'`,
		eventId
	)).map((r) => r.id);
}

/** Players of yours accepted as subs for this event. */
export async function subPlayersOn(user: SessionUser, eventId: string): Promise<PlayerLite[]> {
	const mine = await myPlayerIds(user);
	if (!mine.length) return [];
	return all<PlayerLite>(
		`SELECT p.id, p.first_name, p.color, p.household_id FROM sub_offers o JOIN sub_requests r ON r.id = o.request_id
		 JOIN players p ON p.id = o.player_id
		 WHERE r.event_id = ? AND o.status = 'accepted' AND r.status <> 'cancelled' AND o.player_id IN (${inList(mine)})`,
		eventId,
		...mine
	);
}

/** Someone not on the team who may still see this event: a ref on it, or a family whose player subs in. */
export async function guestAccess(user: SessionUser, e: { id: string; match_id?: string | null }) {
	const ref = await get(
		`SELECT 1 FROM ref_assignments WHERE ref_user_id = ? AND status IN ('requested','accepted','assigned')
		 AND (event_id = ? OR (match_id IS NOT NULL AND match_id = ?))`,
		user.id,
		e.id,
		e.match_id ?? null
	);
	if (ref) return 'ref' as const;
	return (await subPlayersOn(user, e.id)).length ? ('sub' as const) : null;
}

export async function eventDetail(user: SessionUser, eventId: string): Promise<EventDetail> {
	const e = await requireEvent(user, eventId);
	const day = 86400_000;
	const list = await listEvents(user, {
		scope: 'all',
		from: new Date(Date.parse(e.starts_at) - day).toISOString(),
		to: new Date(Date.parse(e.ends_at) + day).toISOString()
	});
	const isStaff = await canManageSchedule(user, e.team_id);
	const base =
		list.find((x) => x.id === eventId) ??
		toDto(user, e, (await myPlayersByTeam(user)).get(e.team_id) ?? (await subPlayersOn(user, eventId)), new Map(), [], isStaff);
	const mine = new Set(await myPlayerIds(user));

	const rsvps = (await all<{
		player_id: string;
		first_name: string;
		last_name: string;
		status: RsvpStatus | null;
		note: string | null;
		present: number | null;
	}>(
		`SELECT p.id player_id, p.first_name, p.last_name, rv.status, rv.note, a.present
		 FROM roster r JOIN players p ON p.id = r.player_id
		 LEFT JOIN rsvps rv ON rv.event_id = ? AND rv.player_id = p.id
		 LEFT JOIN attendance a ON a.event_id = ? AND a.player_id = p.id
		 WHERE r.team_id = ? ORDER BY p.first_name`,
		eventId,
		eventId,
		e.team_id
	)).map<RsvpRow>((r) => ({
		playerId: r.player_id,
		firstName: r.first_name,
		// Families see first names and last initials; staff see full names.
		lastName: isStaff ? r.last_name : r.last_name.charAt(0) + '.',
		status: r.status,
		note: isStaff || mine.has(r.player_id) ? r.note : null,
		present: isStaff ? (r.present === null ? null : !!r.present) : null
	}));

	const counts = { yes: 0, no: 0, maybe: 0, none: 0 };
	for (const r of rsvps) counts[r.status ?? 'none']++;

	// Guests (a ref, a scout, another team's sub) see the game, not who's coming or the carpools with kids in them.
	if (!(await teamAccess(user, e.team_id))) return { ...base, rsvps: [], counts: { yes: 0, no: 0, maybe: 0, none: 0 }, rides: [], canDrive: false };
	return { ...base, rsvps, counts, rides: await ridesFor(user, eventId), canDrive: canDrive(user) };
}

// ---------- Schedule management (coaches, managers, club schedulers) ----------

export interface EventInput {
	type: EventType;
	title?: string | null;
	opponent?: string | null;
	homeAway?: 'home' | 'away' | 'neutral' | null;
	startsAt: string;
	endsAt: string;
	arriveAt?: string | null;
	locationName?: string | null;
	address?: string | null;
	notes?: string | null;
}

const TYPES: EventType[] = ['game', 'practice', 'tournament', 'expo', 'event'];

function validate(input: Partial<EventInput>, partial = false) {
	if (!partial || input.type !== undefined) {
		if (!input.type || !TYPES.includes(input.type)) throw badRequest('type must be game, practice, tournament, expo or event');
	}
	for (const k of ['startsAt', 'endsAt', 'arriveAt'] as const) {
		const v = input[k];
		if (v != null && Number.isNaN(Date.parse(v))) throw badRequest(`${k} must be an ISO 8601 date-time`);
	}
	if (!partial && (!input.startsAt || !input.endsAt)) throw badRequest('startsAt and endsAt are required');
	if (input.startsAt && input.endsAt && Date.parse(input.endsAt) <= Date.parse(input.startsAt))
		throw badRequest('endsAt must be after startsAt');
	if (input.startsAt && input.endsAt && Date.parse(input.endsAt) - Date.parse(input.startsAt) > 14 * 86400_000)
		throw badRequest('An event can last at most 14 days');
	if (input.homeAway != null && !['home', 'away', 'neutral'].includes(input.homeAway)) throw badRequest('homeAway must be home, away or neutral');
	const limits: [keyof EventInput, number][] = [['title', 120], ['opponent', 120], ['locationName', 200], ['address', 300], ['notes', 2000]];
	for (const [k, max] of limits) {
		const v = input[k];
		if (v != null && (typeof v !== 'string' || v.length > max)) throw badRequest(`${k} must be text up to ${max} characters`);
	}
}

const iso = (v: string | null | undefined) => (v ? new Date(v).toISOString() : null);

export async function createEvent(user: SessionUser, teamId: string, input: EventInput) {
	await requireScheduleManager(user, teamId);
	validate(input);
	const eventId = await insertEvent(teamId, input, user.id);
	return eventDetail(user, eventId);
}

/**
 * Put an event on a team's schedule and tell the team. Used by coaches (via
 * createEvent) and by organizations scheduling league games (matchId set).
 */
export async function insertEvent(teamId: string, input: EventInput, byUserId: string | null, opts: { matchId?: string; quiet?: boolean } = {}) {
	validate(input);
	const eventId = id('evt');
	const ts = now();
	await run(
		`INSERT INTO events (id, team_id, type, title, opponent, home_away, starts_at, ends_at, arrive_at,
		  location_name, address, notes, created_by, created_at, updated_at, match_id)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		eventId,
		teamId,
		input.type,
		input.title ?? null,
		input.opponent ?? null,
		input.homeAway ?? null,
		iso(input.startsAt)!,
		iso(input.endsAt)!,
		iso(input.arriveAt),
		input.locationName ?? null,
		input.address ?? null,
		input.notes ?? null,
		byUserId,
		ts,
		ts,
		opts.matchId ?? null
	);
	const e = (await eventRow(eventId))!;
	// Bulk imports tell the team once at the end instead of once per event.
	if (opts.quiet) return eventId;
	await notify(
		await teamAudience(teamId),
		{ kind: 'event_created', title: tl("New on {0}'s schedule", [e.team_name]), body: joined([titleText(e), whenText(e)]), eventId },
		{ except: byUserId ?? undefined }
	);
	return eventId;
}

export async function updateEvent(user: SessionUser, eventId: string, input: Partial<EventInput>) {
	const before = await requireEvent(user, eventId);
	await requireScheduleManager(user, before.team_id);
	// A league game belongs to the league: its time, place and opponent change for both teams at once
	// (the organization moves it). A team can still add notes and an arrival time.
	if (before.match_id) {
		const current: Record<string, string | null> = { type: before.type, opponent: before.opponent, homeAway: before.home_away, startsAt: before.starts_at, endsAt: before.ends_at, locationName: before.location_name, address: before.address };
		const changed = Object.keys(current).filter((k) => {
			if (!(k in input)) return false;
			const v = (input as Record<string, string | null>)[k] ?? null;
			return k === 'startsAt' || k === 'endsAt' ? (v ? Date.parse(v) : null) !== (current[k] ? Date.parse(current[k]!) : null) : (v || null) !== (current[k] || null);
		});
		if (changed.length) throw forbidden('This is a league game. Ask the league to move it; you can still change the notes and arrival time.');
	}
	validate({ ...input, startsAt: input.startsAt ?? before.starts_at, endsAt: input.endsAt ?? before.ends_at }, true);

	const map: Record<string, string> = {
		type: 'type',
		title: 'title',
		opponent: 'opponent',
		homeAway: 'home_away',
		startsAt: 'starts_at',
		endsAt: 'ends_at',
		arriveAt: 'arrive_at',
		locationName: 'location_name',
		address: 'address',
		notes: 'notes'
	};
	const sets: string[] = [];
	const values: (string | null)[] = [];
	for (const [k, col] of Object.entries(map)) {
		if (k in input) {
			sets.push(`${col} = ?`);
			const v = (input as Record<string, string | null>)[k];
			values.push(['startsAt', 'endsAt', 'arriveAt'].includes(k) ? iso(v) : (v ?? null));
		}
	}
	if (!sets.length) return eventDetail(user, eventId);
	await run(
		`UPDATE events SET ${sets.join(', ')}, sequence = sequence + 1, updated_at = ? WHERE id = ?`,
		...values,
		now(),
		eventId
	);
	const after = (await eventRow(eventId))!;
	const changes = describeChanges(before, after);
	if (changes) {
		await notify(
			[...(await teamAudience(after.team_id)), ...(await subAudience(after.id))],
			{ kind: 'event_changed', title: tl("Changed: {0}", [titleText(after)]), body: changes, eventId },
			{ except: user.id }
		);
	}
	return eventDetail(user, eventId);
}

export async function cancelEvent(user: SessionUser, eventId: string, reason: string | null, weather = false) {
	const e = await requireEvent(user, eventId);
	await requireScheduleManager(user, e.team_id);
	// Weather can still call off a league game at a team's own field; anything else is the league's to cancel.
	if (e.match_id && !weather) throw forbidden('This is a league game. Ask the league to cancel or move it.');
	if (reason != null && (typeof reason !== 'string' || reason.length > 300)) throw badRequest('reason must be up to 300 characters');
	await run(
		`UPDATE events SET status = 'cancelled', cancel_reason = ?, sequence = sequence + 1, updated_at = ? WHERE id = ?`,
		reason ?? (weather ? 'Weather' : null),
		now(),
		eventId
	);
	await notify(
		[...(await teamAudience(e.team_id)), ...(await subAudience(eventId))],
		{
			kind: weather ? 'weather' : 'event_cancelled',
			title: weather ? tl('Weather cancellation: {0}', [titleText(e)]) : tl('Cancelled: {0}', [titleText(e)]),
			body: reason ? joined([whenText(e), reason]) : tl('{0}', [whenText(e)]),
			eventId
		},
		{ except: user.id }
	);
	return eventDetail(user, eventId);
}

export async function restoreEvent(user: SessionUser, eventId: string) {
	const e = await requireEvent(user, eventId);
	await requireScheduleManager(user, e.team_id);
	await run(
		`UPDATE events SET status = 'scheduled', cancel_reason = NULL, sequence = sequence + 1, updated_at = ? WHERE id = ?`,
		now(),
		eventId
	);
	await notify(
		[...(await teamAudience(e.team_id)), ...(await subAudience(eventId))],
		{ kind: 'event_changed', title: tl("Back on: {0}", [titleText({ ...e, status: 'scheduled' })]), body: tl('{0}', [whenText(e)]), eventId },
		{ except: user.id }
	);
	return eventDetail(user, eventId);
}

export async function deleteEvent(user: SessionUser, eventId: string) {
	const e = await requireEvent(user, eventId);
	await requireScheduleManager(user, e.team_id);
	if (e.match_id) throw forbidden('This is a league game. Ask the league to cancel or move it.');
	await run('DELETE FROM events WHERE id = ?', eventId);
}

/** When an event starts, written for someone reading in `locale` (Pacific time: server text has no viewer timezone). */
/** In the team's own time zone (named, e.g. EST), so families elsewhere still read it right. */
function whenIn(e: Pick<EventRow, 'starts_at' | 'team_timezone'>, locale: Locale) {
	return new Date(e.starts_at).toLocaleString(dateLocaleFor(locale), {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
		timeZone: e.team_timezone || 'America/Los_Angeles',
		timeZoneName: 'short'
	});
}
/** For notifications: rendered in each recipient's language. */
export const whenText = (e: Pick<EventRow, 'starts_at' | 'team_timezone'>) => (l: Locale) => whenIn(e, l);
export const titleText = (e: Parameters<typeof displayTitle>[0], who: string[] = []) => (l: Locale) => withLocale(l, () => displayTitle(e, who));

function describeChanges(a: EventRow, b: EventRow): Msg | null {
	const parts: Msg[] = [];
	if (a.starts_at !== b.starts_at || a.ends_at !== b.ends_at) parts.push(tl('Now {0}', [whenText(b)]));
	if (a.arrive_at !== b.arrive_at && b.arrive_at) parts.push(tl('New arrival time'));
	if (a.location_name !== b.location_name || a.address !== b.address) parts.push(tl('Location: {0}', [b.location_name ?? b.address ?? 'TBD']));
	if (a.opponent !== b.opponent && b.opponent) parts.push(tl('Opponent: {0}', [b.opponent]));
	if (a.notes !== b.notes && b.notes) parts.push(tl('Note: {0}', [b.notes]));
	if (a.type !== b.type || a.title !== b.title || a.home_away !== b.home_away) parts.push(tl('Details updated'));
	return parts.length ? joined(parts) : null;
}

// ---------- RSVPs and attendance ----------

export async function setRsvp(user: SessionUser, eventId: string, playerId: string, status: RsvpStatus, note?: string | null) {
	const e = await requireEvent(user, eventId);
	if (!['yes', 'no', 'maybe'].includes(status)) throw badRequest('status must be yes, no or maybe');
	if (note != null && (typeof note !== 'string' || note.length > 500)) throw badRequest('note must be up to 500 characters');
	if (!(await canRsvpFor(user, playerId))) throw forbidden('You can only RSVP for your own household');
	if (!rsvpOpen(e)) throw badRequest(e.status === 'cancelled' ? 'This event was cancelled' : 'This event has already started');
	const onRoster = await get('SELECT 1 FROM roster WHERE team_id = ? AND player_id = ?', e.team_id, playerId);
	if (!onRoster) throw badRequest('That player is not on this team');
	await run(
		`INSERT INTO rsvps (event_id, player_id, status, note, responded_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT (event_id, player_id) DO UPDATE SET status = excluded.status, note = excluded.note,
		   responded_by = excluded.responded_by, updated_at = excluded.updated_at`,
		eventId,
		playerId,
		status,
		note ?? null,
		user.id,
		now()
	);
	return eventDetail(user, eventId);
}

export async function setAttendance(user: SessionUser, eventId: string, marks: { playerId: string; present: boolean }[]) {
	const e = await requireEvent(user, eventId);
	await requireScheduleManager(user, e.team_id);
	if (!Array.isArray(marks)) throw badRequest('marks must be a list');
	const roster = new Set((await all<{ player_id: string }>('SELECT player_id FROM roster WHERE team_id = ?', e.team_id)).map((r) => r.player_id));
	await tx(async () => {
		for (const m of marks) {
			if (!roster.has(m?.playerId)) throw badRequest('That player is not on this team');
			await run(
				`INSERT INTO attendance (event_id, player_id, present, marked_by, updated_at) VALUES (?, ?, ?, ?, ?)
				 ON CONFLICT (event_id, player_id) DO UPDATE SET present = excluded.present,
				   marked_by = excluded.marked_by, updated_at = excluded.updated_at`,
				eventId,
				m.playerId,
				m.present ? 1 : 0,
				user.id,
				now()
			);
		}
	});
	return eventDetail(user, eventId);
}

// ---------- Rides ----------

async function ridesFor(user: SessionUser, eventId: string): Promise<Ride[]> {
	const rides = await all<{ id: string; driver_id: string; name: string; direction: Ride['direction']; seats: number; note: string | null }>(
		`SELECT r.id, r.driver_id, u.name, r.direction, r.seats, r.note FROM rides r JOIN users u ON u.id = r.driver_id
		 WHERE r.event_id = ? ORDER BY r.created_at`,
		eventId
	);
	const ids = rides.map((r) => r.id);
	const allPassengers = await all<{ ride_id: string; player_id: string; first_name: string }>(
		`SELECT rp.ride_id, rp.player_id, p.first_name FROM ride_passengers rp JOIN players p ON p.id = rp.player_id
		 WHERE rp.ride_id IN (${inList(ids)}) ORDER BY p.first_name`,
		...ids
	);
	return rides.map((r) => {
		const passengers = allPassengers
			.filter((p) => p.ride_id === r.id)
			.map((p) => ({ playerId: p.player_id, firstName: p.first_name }));
		return {
			id: r.id,
			driverId: r.driver_id,
			driverName: r.name,
			direction: r.direction,
			seats: r.seats,
			note: r.note,
			passengers,
			seatsLeft: r.seats - passengers.length,
			isMine: r.driver_id === user.id
		};
	});
}

export async function offerRide(
	user: SessionUser,
	eventId: string,
	input: { direction: Ride['direction']; seats: number; note?: string | null; playerIds?: string[] }
) {
	const e = await requireEvent(user, eventId);
	if (!canDrive(user)) throw forbidden('Only adults can offer rides');
	if (!(await teamAccess(user, e.team_id))) throw forbidden('Only the team’s families and coaches can offer rides');
	if (input.note != null && (typeof input.note !== 'string' || input.note.length > 300)) throw badRequest('note must be up to 300 characters');
	if (!['to', 'from', 'both'].includes(input.direction)) throw badRequest('direction must be to, from or both');
	const seats = Math.floor(Number(input.seats));
	if (!(seats >= 1 && seats <= 12)) throw badRequest('seats must be between 1 and 12');
	const rideId = id('ride');
	await tx(async () => {
		await run(
			'INSERT INTO rides (id, event_id, driver_id, direction, seats, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
			rideId,
			eventId,
			user.id,
			input.direction,
			seats,
			input.note ?? null,
			now()
		);
		for (const pid of input.playerIds ?? []) await addPassenger(user, rideId, pid, e.team_id);
	});
	await notify(
		(await teamAudience(e.team_id)).filter((u) => u !== user.id),
		{ kind: 'ride', title: tl("{0} is driving", [user.name]), body: seats === 1 ? tl('{0} · 1 seat', [titleText(e)]) : tl('{0} · {1} seats', [titleText(e), seats]), eventId }
	);
	return eventDetail(user, eventId);
}

async function addPassenger(user: SessionUser, rideId: string, playerId: string, teamId: string) {
	if (!(await canRsvpFor(user, playerId)) || !isGuardian(user)) throw forbidden('Only a guardian can book a seat for a player');
	if (!(await get('SELECT 1 FROM roster WHERE team_id = ? AND player_id = ?', teamId, playerId))) throw badRequest('Player is not on this team');
	await tx(async () => {
		// Lock the ride so two families can't take the last seat at once.
		const ride = await get<{ seats: number }>('SELECT seats FROM rides WHERE id = ? FOR UPDATE', rideId);
		if (!ride) throw notFound('Ride not found');
		const taken = (await get<{ n: number }>('SELECT COUNT(*) n FROM ride_passengers WHERE ride_id = ?', rideId))!.n;
		if (taken >= ride.seats) throw badRequest('This ride is full');
		await run('INSERT INTO ride_passengers (ride_id, player_id, added_by) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', rideId, playerId, user.id);
	});
}

export async function joinRide(user: SessionUser, rideId: string, playerId: string) {
	const ride = await get<{ event_id: string; driver_id: string }>('SELECT event_id, driver_id FROM rides WHERE id = ?', rideId);
	if (!ride) throw notFound('Ride not found');
	const e = await requireEvent(user, ride.event_id);
	if (!(await teamAccess(user, e.team_id))) throw forbidden('Only the team’s families can join a ride');
	await addPassenger(user, rideId, playerId, e.team_id);
	const p = (await playerRow(playerId))!;
	await notify([ride.driver_id], {
		kind: 'ride',
		title: tl("{0} is riding with you", [p.first_name]),
		body: tl("{0} · booked by {1}", [titleText(e), user.name]),
		eventId: e.id
	}, { except: user.id });
	return eventDetail(user, ride.event_id);
}

export async function leaveRide(user: SessionUser, rideId: string, playerId: string) {
	const ride = await get<{ event_id: string; driver_id: string }>('SELECT event_id, driver_id FROM rides WHERE id = ?', rideId);
	if (!ride) throw notFound('Ride not found');
	await requireEvent(user, ride.event_id);
	if (ride.driver_id !== user.id && !(await canRsvpFor(user, playerId))) throw forbidden();
	await run('DELETE FROM ride_passengers WHERE ride_id = ? AND player_id = ?', rideId, playerId);
	return eventDetail(user, ride.event_id);
}

export async function cancelRide(user: SessionUser, rideId: string) {
	const ride = await get<{ event_id: string; driver_id: string }>('SELECT event_id, driver_id FROM rides WHERE id = ?', rideId);
	if (!ride) throw notFound('Ride not found');
	if (ride.driver_id !== user.id) throw forbidden('Only the driver can cancel this ride');
	const e = (await eventRow(ride.event_id))!;
	const families = (await all<{ id: string }>(
		`SELECT DISTINCT u.id FROM ride_passengers rp JOIN players p ON p.id = rp.player_id
		 JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE rp.ride_id = ?`,
		rideId
	)).map((r) => r.id);
	await run('DELETE FROM rides WHERE id = ?', rideId);
	await notify(families, { kind: 'ride', title: tl("{0} can no longer drive", [user.name]), body: tl("{0} · find another ride", [titleText(e)]), eventId: e.id }, { except: user.id });
	return eventDetail(user, ride.event_id);
}

/** Lowercase and without accents, so "fútbol" matches "futbol". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const TYPE_LABEL: Record<EventType, string> = { game: 'Game', practice: 'Practice', tournament: 'Tournament', expo: 'Expo', event: 'Event' };

/**
 * Search the family and coaching schedule, a year back and a year ahead, by
 * title, opponent, team, place, notes, kind of event or kid. Every word has to
 * match. Upcoming events come first (soonest first), then past ones (latest first).
 */
export async function searchEvents(user: SessionUser, query: unknown): Promise<{ upcoming: TeamEvent[]; past: TeamEvent[] }> {
	if (typeof query !== 'string') throw badRequest('Type something to search for');
	const words = fold(query.trim()).split(/\s+/).filter(Boolean).slice(0, 8);
	if (!words.length || query.trim().length > 100) throw badRequest('Search for up to 100 characters');
	const events = await listEvents(user, {
		from: new Date(Date.now() - 365 * 86400_000).toISOString(),
		to: new Date(Date.now() + 365 * 86400_000).toISOString(),
		includeCancelled: true
	});
	const hits = events.filter((e) => {
		const text = fold(
			[e.displayTitle, e.title, e.opponent, e.teamName, e.locationName, e.address, e.notes, e.sport, TYPE_LABEL[e.type], t(TYPE_LABEL[e.type]), ...e.players.map((p) => p.firstName)]
				.filter(Boolean)
				.join(' \n ')
		);
		return words.every((w) => text.includes(w));
	});
	const nowIso = new Date().toISOString();
	return {
		upcoming: hits.filter((e) => e.endsAt >= nowIso).slice(0, 50),
		past: hits.filter((e) => e.endsAt < nowIso).reverse().slice(0, 50)
	};
}

/**
 * Hourly: a day or so before each game or practice, remind families who haven't said whether
 * their kid is coming (once per kid per event). "RSVP reminders" in Settings decides the push.
 */
export async function sendRsvpReminders() {
	const from = new Date(Date.now() + 12 * 3600_000).toISOString();
	const to = new Date(Date.now() + 36 * 3600_000).toISOString();
	const due = await all<{ event_id: string; player_id: string; first_name: string; household_id: string; starts_at: string; team_timezone: string; title: string | null; type: EventRow['type']; opponent: string | null; home_away: EventRow['home_away']; sport: string; team_name: string; status: EventRow['status'] }>(
		`SELECT e.id event_id, p.id player_id, p.first_name, p.household_id, e.starts_at, t.timezone team_timezone, e.title, e.type, e.opponent, e.home_away, t.sport, t.name team_name, e.status
		 FROM events e JOIN teams t ON t.id = e.team_id JOIN roster r ON r.team_id = e.team_id JOIN players p ON p.id = r.player_id
		 WHERE e.status = 'scheduled' AND e.starts_at BETWEEN ? AND ? AND t.archived = 0
		   AND NOT EXISTS (SELECT 1 FROM rsvps v WHERE v.event_id = e.id AND v.player_id = p.id)
		   AND NOT EXISTS (SELECT 1 FROM rsvp_reminders m WHERE m.event_id = e.id AND m.player_id = p.id)`,
		from,
		to
	);
	for (const d of due) {
		await run('INSERT INTO rsvp_reminders (event_id, player_id, sent_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', d.event_id, d.player_id, now());
		// Guardians, and the player's own login from 13 (they can answer for themselves).
		const to = (await all<{ id: string; player_id: string | null }>('SELECT id, player_id FROM users WHERE household_id = ? AND (player_id IS NULL OR player_id = ?)', d.household_id, d.player_id)).map((u) => u.id);
		await notify(to, { kind: 'rsvp_reminder', title: tl('Is {0} going?', [d.first_name]), body: joined([titleText(d), whenText(d)]), eventId: d.event_id });
	}
	return due.length;
}

