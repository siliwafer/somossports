/**
 * Subs. A coach asks for extra players for one game. Open requests for the
 * next few days show on the Find a team page; families offer a player (or an
 * adult or teen offers themself). Anyone on the team can accept or decline.
 * Strangers see the town and venue name, not the street address, until accepted.
 */
import { tl } from './locale.ts';
import { all, get, run, now, id, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { ageOn, canManageSchedule, isGuardian, myPlayerIds, requireNotSuspended, teamAccess, userTier } from './policy.ts';
import { notify, teamAudience } from './notify.ts';
import { displayTitle, eventRow, titleText } from './events.ts';
import type { SubOffer, SubRequest } from '../types.ts';

const clean = (s: unknown, max = 100) => (typeof s === 'string' ? s.trim().slice(0, max) : '');

interface RequestRow {
	id: string;
	event_id: string;
	team_id: string;
	spots: number;
	position: string | null;
	note: string | null;
	status: SubRequest['status'];
	team_name: string;
	team_color: string;
	sport: string;
	age_group: string | null;
	gender: string | null;
	city: string | null;
	starts_at: string;
	ends_at: string;
	location_name: string | null;
	type: import('../types.ts').EventType;
	title: string | null;
	opponent: string | null;
	home_away: 'home' | 'away' | 'neutral' | null;
	event_status: 'scheduled' | 'cancelled';
}

const REQUEST_SELECT = `SELECT r.*, t.name team_name, t.color team_color, t.sport, t.age_group, t.gender, t.city,
	e.starts_at, e.ends_at, e.location_name, e.type, e.title, e.opponent, e.home_away, e.status event_status
	FROM sub_requests r JOIN teams t ON t.id = r.team_id JOIN events e ON e.id = r.event_id`;

/** Can this person accept or decline subs for the team: coaches, its families and adult players. */
async function onTeam(user: SessionUser, teamId: string) {
	const a = await teamAccess(user, teamId);
	return a === 'staff' || a === 'club' || a === 'family' || (a === 'player' && userTier(user) === 'adult');
}

async function toDto(user: SessionUser, r: RequestRow): Promise<SubRequest> {
	const canDecide = await onTeam(user, r.team_id);
	const mine = await myPlayerIds(user);
	const offers = await all<{ id: string; player_id: string; first_name: string; last_name: string; birthdate: string; offered_by: string | null; message: string | null; status: SubOffer['status']; created_at: string }>(
		`SELECT o.id, o.player_id, p.first_name, p.last_name, p.birthdate, u.name offered_by, o.message, o.status, o.created_at
		 FROM sub_offers o JOIN players p ON p.id = o.player_id LEFT JOIN users u ON u.id = o.offered_by
		 WHERE o.request_id = ? ORDER BY o.created_at`,
		r.id
	);
	const filled = offers.filter((o) => o.status === 'accepted').length;
	return {
		id: r.id,
		eventId: r.event_id,
		teamId: r.team_id,
		teamName: r.team_name,
		teamColor: r.team_color,
		sport: r.sport,
		ageGroup: r.age_group,
		gender: r.gender,
		city: r.city,
		title: displayTitle({ ...r, sport: r.sport, team_name: r.team_name, status: r.event_status }, []),
		startsAt: r.starts_at,
		endsAt: r.ends_at,
		locationName: r.location_name,
		spots: r.spots,
		filled,
		position: r.position,
		note: r.note,
		status: r.status,
		canDecide,
		offers: offers
			.filter((o) => canDecide || mine.includes(o.player_id))
			.map((o) => ({
				id: o.id,
				playerId: o.player_id,
				playerName: canDecide ? `${o.first_name} ${o.last_name}` : o.first_name,
				age: ageOn(o.birthdate),
				offeredBy: o.offered_by,
				message: o.message,
				status: o.status,
				createdAt: o.created_at
			}))
	};
}

/** A coach asks for subs for one of the team's upcoming events. */
export async function createSubRequest(user: SessionUser, eventId: string, input: { spots?: unknown; position?: unknown; note?: unknown }) {
	const e = await eventRow(eventId);
	if (!e) throw notFound('Event not found');
	if (!(await canManageSchedule(user, e.team_id))) throw forbidden('Only coaches and team managers can ask for subs');
	if (e.status === 'cancelled') throw badRequest('This event is cancelled');
	if (Date.parse(e.ends_at) < Date.now()) throw badRequest('This event is over');
	const spots = Math.min(Math.max(Number(input.spots) || 1, 1), 20);
	const rid = id('sub');
	await run(
		'INSERT INTO sub_requests (id, event_id, team_id, spots, position, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
		rid,
		eventId,
		e.team_id,
		spots,
		clean(input.position, 60) || null,
		clean(input.note, 400) || null,
		user.id,
		now()
	);
	await notify(await teamAudience(e.team_id), { kind: 'sub_request', title: spots === 1 ? tl('{0} needs a sub', [e.team_name]) : tl('{0} needs {1} subs', [e.team_name, spots]), body: tl("{0}. Know someone? They can offer on Find a team.", [titleText(e)]), eventId }, { except: user.id });
	return getSubRequest(user, rid);
}

export async function getSubRequest(user: SessionUser, requestId: string) {
	const r = await get<RequestRow>(`${REQUEST_SELECT} WHERE r.id = ?`, requestId);
	if (!r) throw notFound('Sub request not found');
	return toDto(user, r);
}

export async function cancelSubRequest(user: SessionUser, requestId: string) {
	const r = await get<RequestRow>(`${REQUEST_SELECT} WHERE r.id = ?`, requestId);
	if (!r) throw notFound('Sub request not found');
	if (!(await canManageSchedule(user, r.team_id))) throw forbidden();
	await run("UPDATE sub_requests SET status = 'cancelled' WHERE id = ?", requestId);
	// Accepted subs lose access to the game, and their families hear it's off.
	await tellSubs(r, (await all<{ player_id: string }>("SELECT player_id FROM sub_offers WHERE request_id = ? AND status = 'accepted'", requestId)).map((o) => o.player_id));
	return getSubRequest(user, requestId);
}

/** Requests on one event, for the event page. */
export async function subRequestsForEvent(user: SessionUser, eventId: string) {
	const rows = await all<RequestRow>(`${REQUEST_SELECT} WHERE r.event_id = ? AND r.status <> 'cancelled' ORDER BY r.created_at`, eventId);
	return Promise.all(rows.map((r) => toDto(user, r)));
}

/** Open requests in the next few days, for the Find a team page. */
export async function openSubRequests(user: SessionUser, query: { days?: number; sport?: string | null } = {}) {
	const days = Math.min(Math.max(query.days ?? 7, 1), 30);
	const args: string[] = [new Date().toISOString(), new Date(Date.now() + days * 86400_000).toISOString()];
	let where = "r.status = 'open' AND e.status = 'scheduled' AND e.starts_at BETWEEN ? AND ?";
	if (query.sport) (where += ' AND t.sport = ?'), args.push(query.sport);
	const rows = await all<RequestRow>(`${REQUEST_SELECT} WHERE ${where} ORDER BY e.starts_at LIMIT 100`, ...args);
	return Promise.all(rows.map((r) => toDto(user, r)));
}

/** Offer to sub: a guardian offers their kids, a teen or adult player offers themself. */
export async function offerSub(user: SessionUser, requestId: string, input: { playerIds?: unknown; message?: unknown }) {
	const r = await get<RequestRow>(`${REQUEST_SELECT} WHERE r.id = ?`, requestId);
	if (!r || r.status !== 'open') throw badRequest('This team isn’t looking for subs any more');
	if (userTier(user) === 'child') throw forbidden('Ask a parent to offer for you');
	requireNotSuspended(user);
	const mine = new Set(await myPlayerIds(user));
	const ids = Array.isArray(input.playerIds) ? input.playerIds.filter((p): p is string => typeof p === 'string') : user.playerId ? [user.playerId] : [];
	if (!ids.length) throw badRequest('Choose who can sub');
	const onRoster = new Set((await all<{ player_id: string }>(`SELECT player_id FROM roster WHERE team_id = ? AND player_id IN (${inList(ids)})`, r.team_id, ...ids)).map((x) => x.player_id));
	const message = clean(input.message, 400) || null;
	let added = 0;
	for (const pid of ids) {
		if (!mine.has(pid) || (!isGuardian(user) && pid !== user.playerId)) throw forbidden('You can only offer your own players');
		if (onRoster.has(pid)) continue;
		const res = await run(
			`INSERT INTO sub_offers (id, request_id, player_id, offered_by, message, created_at) VALUES (?, ?, ?, ?, ?, ?)
			 ON CONFLICT (request_id, player_id) DO UPDATE SET status = 'pending', message = EXCLUDED.message WHERE sub_offers.status IN ('withdrawn','declined')`,
			id('sbo'),
			requestId,
			pid,
			user.id,
			message,
			now()
		);
		added += res.changes;
	}
	if (added) await notify(await teamAudience(r.team_id), { kind: 'sub_offer', title: tl("Sub offer for {0}", [r.team_name]), body: tl("{0} offered to sub. Open the game to accept or decline.", [user.name]), eventId: r.event_id }, { except: user.id });
	return getSubRequest(user, requestId);
}

export async function withdrawOffer(user: SessionUser, offerId: string) {
	const o = await get<{ request_id: string; player_id: string; status: string }>('SELECT * FROM sub_offers WHERE id = ?', offerId);
	if (!o || !(await myPlayerIds(user)).includes(o.player_id)) throw notFound('Offer not found');
	await run("UPDATE sub_offers SET status = 'withdrawn', decided_at = ? WHERE id = ?", now(), offerId);
	await refreshStatus(o.request_id);
	return getSubRequest(user, o.request_id);
}

async function refreshStatus(requestId: string) {
	const r = (await get<{ spots: number; status: string }>('SELECT spots, status FROM sub_requests WHERE id = ?', requestId))!;
	if (r.status === 'cancelled') return;
	const filled = Number((await get<{ n: number }>("SELECT COUNT(*) n FROM sub_offers WHERE request_id = ? AND status = 'accepted'", requestId))!.n);
	await run('UPDATE sub_requests SET status = ? WHERE id = ?', filled >= r.spots ? 'filled' : 'open', requestId);
}

async function tellSubs(r: RequestRow, playerIds: string[]) {
	for (const pid of playerIds) {
		const p = await get<{ first_name: string; household_id: string }>('SELECT first_name, household_id FROM players WHERE id = ?', pid);
		if (!p) continue;
		const family = (await all<{ id: string }>('SELECT id FROM users WHERE household_id = ? OR player_id = ?', p.household_id, pid)).map((u) => u.id);
		await notify(family, { kind: 'sub_decision', title: r.team_name, body: tl("{0} doesn't need {1} to sub for {2} any more.", [r.team_name, p.first_name, r.title]) });
	}
}

/** The team takes back an accepted sub (plans changed); their family hears, and the game leaves their schedule. */
export async function removeSub(user: SessionUser, offerId: string) {
	const o = await get<{ request_id: string; player_id: string; status: string }>('SELECT * FROM sub_offers WHERE id = ?', offerId);
	if (!o) throw notFound('Offer not found');
	const r = (await get<RequestRow>(`${REQUEST_SELECT} WHERE r.id = ?`, o.request_id))!;
	if (!(await canManageSchedule(user, r.team_id))) throw forbidden('Only the team’s coaches can remove a sub');
	if (o.status !== 'accepted') throw badRequest('Only an accepted sub can be removed');
	await run("UPDATE sub_offers SET status = 'declined', decided_by = ?, decided_at = ? WHERE id = ?", user.id, now(), offerId);
	await refreshStatus(o.request_id);
	await tellSubs(r, [o.player_id]);
	return getSubRequest(user, o.request_id);
}

/** Someone on the team accepts or declines an offer. */
export async function decideOffer(user: SessionUser, offerId: string, action: unknown) {
	if (action !== 'accept' && action !== 'decline') throw badRequest('action must be accept or decline');
	const o = await get<{ request_id: string; player_id: string; offered_by: string | null; status: string }>('SELECT * FROM sub_offers WHERE id = ?', offerId);
	if (!o) throw notFound('Offer not found');
	const r = (await get<RequestRow>(`${REQUEST_SELECT} WHERE r.id = ?`, o.request_id))!;
	if (!(await onTeam(user, r.team_id))) throw forbidden('Only people on the team can decide');
	if (o.status !== 'pending') throw badRequest('That offer was already answered');
	if (action === 'accept') {
		const filled = Number((await get<{ n: number }>("SELECT COUNT(*) n FROM sub_offers WHERE request_id = ? AND status = 'accepted'", o.request_id))!.n);
		if (filled >= r.spots) throw badRequest('All the spots are filled');
	}
	await run('UPDATE sub_offers SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?', action === 'accept' ? 'accepted' : 'declined', user.id, now(), offerId);
	await refreshStatus(o.request_id);
	const player = (await get<{ first_name: string; household_id: string }>('SELECT first_name, household_id FROM players WHERE id = ?', o.player_id))!;
	const family = (await all<{ id: string }>('SELECT id FROM users WHERE household_id = ?', player.household_id)).map((u) => u.id);
	await notify(family, {
		kind: 'sub_decision',
		title: r.team_name,
		body: action === 'accept' ? tl("{0} is subbing: {1}. It's on your schedule with the address.", [player.first_name, r.title]) : tl('{0} found enough subs for {1}. Thanks for offering!', [r.team_name, r.title]),
		eventId: action === 'accept' ? r.event_id : undefined
	});
	return getSubRequest(user, o.request_id);
}
