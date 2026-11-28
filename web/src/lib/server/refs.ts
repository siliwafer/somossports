/**
 * Referees. Anyone with an adult account can turn on a ref profile (sports,
 * town). Organizations assign refs to league games or request them; coaches
 * can request a ref for their own games. A ref sees each game they're on:
 * when, where, both teams, coaches and rosters (names and jerseys).
 */
import { teamZone } from './teams.ts';
import { dateLocaleFor, type Locale } from '../i18n/core.ts';
import { tl, joined } from './locale.ts';
import { all, get, run, now, id, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { canManageSchedule, userTier } from './policy.ts';
import { notify } from './notify.ts';
import { orgRoles } from './orgs.ts';
import { mapsUrl } from './events.ts';
import { sport as sportInfo } from '../sports.ts';
import type { RefGame, RefProfile } from '../types.ts';

const clean = (s: unknown, max = 100) => (typeof s === 'string' ? s.trim().slice(0, max) : '');

export async function refProfile(userId: string): Promise<RefProfile | null> {
	const r = await get<{ user_id: string; name: string; sports: string; city: string | null; bio: string | null; available: number }>(
		'SELECT p.*, u.name FROM referee_profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?',
		userId
	);
	return r ? { userId: r.user_id, name: r.name, sports: r.sports ? r.sports.split(',') : [], city: r.city, bio: r.bio, available: !!r.available } : null;
}

/** Turn on or edit your ref profile. `enabled: false` removes it. */
export async function saveRefProfile(user: SessionUser, input: { enabled?: unknown; sports?: unknown; city?: unknown; bio?: unknown; available?: unknown }) {
	if (userTier(user) === 'child') throw forbidden('Ref profiles are for teens and adults');
	if (input.enabled === false) {
		await run('DELETE FROM referee_profiles WHERE user_id = ?', user.id);
		return null;
	}
	const sports = Array.isArray(input.sports) ? input.sports.filter((s): s is string => typeof s === 'string').map((s) => s.slice(0, 40)).slice(0, 20) : [];
	await run(
		`INSERT INTO referee_profiles (user_id, sports, city, bio, available, created_at) VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT (user_id) DO UPDATE SET sports = EXCLUDED.sports, city = EXCLUDED.city, bio = EXCLUDED.bio, available = EXCLUDED.available`,
		user.id,
		sports.join(','),
		clean(input.city, 60) || null,
		clean(input.bio, 400) || null,
		input.available === false ? 0 : 1,
		now()
	);
	return refProfile(user.id);
}

/** Refs to pick from: available, optionally by sport and town. */
export async function findRefs(user: SessionUser, query: { sport?: string | null; q?: string | null }) {
	const where = ['p.available = 1'];
	const args: string[] = [];
	if (query.sport) (where.push("(',' || p.sports || ',') LIKE ?"), args.push(`%,${query.sport},%`));
	if (query.q?.trim()) (where.push('(u.name ILIKE ? OR p.city ILIKE ?)'), args.push(`%${query.q.trim()}%`, `%${query.q.trim()}%`));
	const rows = await all<{ user_id: string }>(
		`SELECT p.user_id FROM referee_profiles p JOIN users u ON u.id = p.user_id WHERE ${where.join(' AND ')} ORDER BY u.name LIMIT 100`,
		...args
	);
	return (await Promise.all(rows.map((r) => refProfile(r.user_id)))).filter((r): r is RefProfile => !!r);
}

/** Who may put refs on this game: the league's organization for a match, the team's coaches for an event. */
async function canPlaceRefs(user: SessionUser, target: { matchId?: string | null; eventId?: string | null }) {
	if (target.matchId) {
		const org = await get<{ org_id: string }>(
			'SELECT l.org_id FROM matches m JOIN divisions d ON d.id = m.division_id JOIN leagues l ON l.id = d.league_id WHERE m.id = ?',
			target.matchId
		);
		if (!org) throw notFound('Game not found');
		const roles = await orgRoles(user.id, org.org_id);
		// Gate and ticketing staff don't place refs.
		return roles.some((r) => r === 'admin' || r === 'scheduler' || r === 'ref_coordinator') ? org.org_id : false;
	}
	const e = await get<{ team_id: string; match_id: string | null }>('SELECT team_id, match_id FROM events WHERE id = ?', target.eventId ?? '');
	if (!e) throw notFound('Event not found');
	if (e.match_id) return canPlaceRefs(user, { matchId: e.match_id });
	return (await canManageSchedule(user, e.team_id)) ? null : false;
}

/**
 * Put a ref on a game. `mode: 'assign'` confirms them straight away (they
 * agreed elsewhere); `'request'` asks them first.
 */
export async function placeRef(
	user: SessionUser,
	input: { matchId?: unknown; eventId?: unknown; refUserId?: unknown; role?: unknown; mode?: unknown; note?: unknown }
) {
	const matchId = typeof input.matchId === 'string' ? input.matchId : null;
	const eventId = typeof input.eventId === 'string' && !matchId ? input.eventId : null;
	if (!matchId && !eventId) throw badRequest('matchId or eventId is required');
	const org = await canPlaceRefs(user, { matchId, eventId });
	if (org === false) throw forbidden('Only the organization or the team’s coaches can add refs');
	const refId = typeof input.refUserId === 'string' ? input.refUserId : '';
	const profile = await refProfile(refId);
	if (!profile) throw notFound('That person has no ref profile');
	const role = ['referee', 'assistant', 'scorekeeper'].includes(input.role as string) ? (input.role as string) : 'referee';
	const status = input.mode === 'assign' ? 'assigned' : 'requested';
	const existing = await get<{ id: string }>(
		"SELECT id FROM ref_assignments WHERE ref_user_id = ? AND status IN ('requested','accepted','assigned') AND (match_id = ? OR event_id = ?)",
		refId,
		matchId,
		eventId
	);
	if (existing) throw badRequest(`${profile.name} is already on this game`);
	const aid = id('ref');
	await run(
		'INSERT INTO ref_assignments (id, match_id, event_id, ref_user_id, role, status, org_id, assigned_by, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
		aid,
		matchId,
		eventId,
		refId,
		role,
		status,
		org || null,
		user.id,
		clean(input.note, 300) || null,
		now()
	);
	const game = (await gamesFor(refId, [aid]))[0];
	const zone = await teamZone((await get<{ team_id: string }>(
		'SELECT COALESCE((SELECT team_id FROM events WHERE id = ?), (SELECT home_team_id FROM matches WHERE id = ?)) team_id', eventId, matchId
	))?.team_id);
	await notify([refId], {
		kind: status === 'assigned' ? 'ref_assignment' : 'ref_request',
		title: status === 'assigned' ? tl('You’re reffing a game') : tl('Can you ref a game?'),
		body: game ? joined([game.title, (l: Locale) => new Date(game.startsAt).toLocaleString(dateLocaleFor(l), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone, timeZoneName: 'short' })]) : tl('Open Somos Sports for details')
	});
	return game;
}

/** The ref answers a request, or backs out. */
export async function answerRef(user: SessionUser, assignmentId: string, action: unknown) {
	if (!['accept', 'decline'].includes(action as string)) throw badRequest('action must be accept or decline');
	const a = await get<{ ref_user_id: string; assigned_by: string | null; status: string }>('SELECT * FROM ref_assignments WHERE id = ?', assignmentId);
	if (!a || a.ref_user_id !== user.id) throw notFound('Assignment not found');
	if (a.status === 'cancelled') throw badRequest('This game no longer needs you');
	await run('UPDATE ref_assignments SET status = ?, decided_at = ? WHERE id = ?', action === 'accept' ? 'accepted' : 'declined', now(), assignmentId);
	if (a.assigned_by) await notify([a.assigned_by], { kind: 'ref_request', title: action === 'accept' ? tl('{0} will ref', [user.name]) : tl('{0} can’t ref', [user.name]), body: tl("Open the game for details.") });
	return (await gamesFor(user.id, [assignmentId]))[0] ?? null;
}

/** Whoever placed a ref (or the org) takes them off a game. */
export async function removeRef(user: SessionUser, assignmentId: string) {
	const a = await get<{ match_id: string | null; event_id: string | null; ref_user_id: string }>('SELECT * FROM ref_assignments WHERE id = ?', assignmentId);
	if (!a) throw notFound('Assignment not found');
	if ((await canPlaceRefs(user, { matchId: a.match_id, eventId: a.event_id })) === false) throw forbidden();
	await run("UPDATE ref_assignments SET status = 'cancelled', decided_at = ? WHERE id = ?", now(), assignmentId);
	await notify([a.ref_user_id], { kind: 'ref_assignment', title: tl("A game you were reffing changed"), body: tl("You’re no longer needed for it.") });
}

/** Refs on an event (directly or through its match), for the event page. */
export async function refsOnEvent(eventId: string) {
	const e = await get<{ match_id: string | null }>('SELECT match_id FROM events WHERE id = ?', eventId);
	return all<{ id: string; userId: string; name: string; role: string; status: string }>(
		`SELECT a.id, a.ref_user_id "userId", u.name, a.role, a.status FROM ref_assignments a JOIN users u ON u.id = a.ref_user_id
		 WHERE a.status IN ('requested','accepted','assigned') AND (a.event_id = ? OR (a.match_id IS NOT NULL AND a.match_id = ?))`,
		eventId,
		e?.match_id ?? null
	);
}

/** A ref's games: upcoming by default, with teams and rosters. */
export async function myRefGames(user: SessionUser, opts: { from?: string; to?: string } = {}) {
	const from = opts.from ?? new Date(Date.now() - 6 * 3600_000).toISOString();
	const to = opts.to ?? new Date(Date.now() + 60 * 86400_000).toISOString();
	const ids = (await all<{ id: string }>(
		`SELECT a.id FROM ref_assignments a
		 LEFT JOIN matches m ON m.id = a.match_id LEFT JOIN events e ON e.id = a.event_id
		 WHERE a.ref_user_id = ? AND a.status IN ('requested','accepted','assigned')
		 AND COALESCE(m.starts_at, e.starts_at) BETWEEN ? AND ?
		 ORDER BY COALESCE(m.starts_at, e.starts_at)`,
		user.id,
		from,
		to
	)).map((r) => r.id);
	return gamesFor(user.id, ids);
}

async function gamesFor(refUserId: string, assignmentIds: string[]): Promise<RefGame[]> {
	if (!assignmentIds.length) return [];
	const rows = await all<{
		id: string; role: RefGame['role']; status: RefGame['status']; note: string | null; assigned_by_name: string | null; org_name: string | null;
		match_id: string | null; event_id: string | null;
	}>(
		`SELECT a.*, u.name assigned_by_name, o.name org_name FROM ref_assignments a
		 LEFT JOIN users u ON u.id = a.assigned_by LEFT JOIN organizations o ON o.id = a.org_id
		 WHERE a.id IN (${inList(assignmentIds)}) AND a.ref_user_id = ?`,
		...assignmentIds,
		refUserId
	);
	const out: RefGame[] = [];
	for (const a of rows) {
		let teamIds: string[];
		let when: { starts_at: string; ends_at: string; location_name: string | null; address: string | null };
		let sport: string;
		let title: string;
		if (a.match_id) {
			const m = (await get<{ home_team_id: string | null; away_team_id: string | null; starts_at: string; ends_at: string; location_name: string | null; address: string | null; sport: string; division: string }>(
				`SELECT m.*, l.sport, d.name division FROM matches m JOIN divisions d ON d.id = m.division_id JOIN leagues l ON l.id = d.league_id WHERE m.id = ?`,
				a.match_id
			))!;
			teamIds = [m.home_team_id, m.away_team_id].filter((t): t is string => !!t);
			when = m;
			sport = m.sport;
			const names = await all<{ id: string; name: string }>(`SELECT id, name FROM teams WHERE id IN (${inList(teamIds.length ? teamIds : [''])})`, ...(teamIds.length ? teamIds : ['']));
			const n = (t: string | null) => names.find((x) => x.id === t)?.name ?? 'TBD';
			title = `${n(m.home_team_id)} vs. ${n(m.away_team_id)} · ${m.division}`;
		} else {
			const e = (await get<{ team_id: string; team_name: string; opponent: string | null; title: string | null; type: string; starts_at: string; ends_at: string; location_name: string | null; address: string | null; sport: string }>(
				'SELECT e.*, t.name team_name, t.sport FROM events e JOIN teams t ON t.id = e.team_id WHERE e.id = ?',
				a.event_id
			))!;
			teamIds = [e.team_id];
			when = e;
			sport = e.sport;
			title = e.opponent ? `${e.team_name} vs. ${e.opponent}` : `${e.team_name}: ${e.title ?? sportInfo(e.sport).game}`;
		}
		const teams = [];
		for (const t of teamIds) {
			const team = (await get<{ id: string; name: string; color: string }>('SELECT id, name, color FROM teams WHERE id = ?', t))!;
			teams.push({
				...team,
				coaches: (await all<{ name: string }>('SELECT u.name FROM team_staff s JOIN users u ON u.id = s.user_id WHERE s.team_id = ? ORDER BY s.role, u.name', t)).map((c) => c.name),
				roster: (await all<{ first_name: string; last_name: string; jersey: string | null }>(
					'SELECT p.first_name, p.last_name, r.jersey FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ? ORDER BY CASE WHEN r.jersey ~ \'^[0-9]+$\' THEN r.jersey::int END NULLS LAST, p.first_name',
					t
				)).map((p) => ({ firstName: p.first_name, lastName: p.last_name, jersey: p.jersey }))
			});
		}
		const others = await all<{ name: string; role: string }>(
			`SELECT u.name, a.role FROM ref_assignments a JOIN users u ON u.id = a.ref_user_id
			 WHERE a.status IN ('accepted','assigned') AND a.ref_user_id <> ? AND (a.match_id = ? OR a.event_id = ?)`,
			refUserId,
			a.match_id,
			a.event_id
		);
		out.push({
			assignmentId: a.id,
			role: a.role,
			status: a.status,
			assignedBy: a.assigned_by_name,
			orgName: a.org_name,
			note: a.note,
			sport,
			title,
			startsAt: when.starts_at,
			endsAt: when.ends_at,
			locationName: when.location_name,
			address: when.address,
			mapsUrl: mapsUrl(when.address, when.location_name),
			teams,
			otherRefs: others
		});
	}
	return out.sort((x, y) => x.startsAt.localeCompare(y.startsAt));
}
