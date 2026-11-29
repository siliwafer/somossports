/**
 * Discover: rec and club teams that chose to be listed, and the join requests
 * families send them. A listing shows only the team's own details (sport,
 * age group, where, who coaches), never its players.
 */
import { tl } from './locale.ts';
import { all, get, run, now, id, tx, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { ageOn, canManageRoster, isGuardian, myPlayerIds, requireNotSuspended } from './policy.ts';
import { notify } from './notify.ts';
import { postSystemMessage } from './chat.ts';
import { LEVELS, GENDERS, sport as sportInfo } from '../sports.ts';
import type { DiscoverTeam, JoinRequest } from '../types.ts';
import { syncTeamPlayerFees } from './payments.ts';

interface ListingRow {
	id: string;
	name: string;
	sport: string;
	season: string;
	age_group: string | null;
	gender: DiscoverTeam['gender'];
	level: DiscoverTeam['level'];
	city: string | null;
	about: string | null;
	color: string;
	club_name: string | null;
	recruiting: number;
	roster_count: number;
	coaches: string | null;
}

export interface DiscoverQuery {
	q?: string | null;
	sport?: string | null;
	level?: string | null;
	gender?: string | null;
}

/** Listed teams matching the filters, plus which sports have listings (for the filter chips). */
export async function discoverTeams(user: SessionUser, query: DiscoverQuery) {
	const where = ['t.listed = 1', 't.archived = 0'];
	const args: string[] = [];
	if (query.sport) (where.push('t.sport = ?'), args.push(query.sport));
	if (query.level && LEVELS.some((l) => l.id === query.level)) (where.push('t.level = ?'), args.push(query.level));
	if (query.gender && GENDERS.some((g) => g.id === query.gender)) (where.push("(t.gender = ? OR t.gender = 'coed' OR t.gender IS NULL)"), args.push(query.gender));
	const q = query.q?.trim().slice(0, 60);
	if (q) {
		where.push("(t.name ILIKE ? OR c.name ILIKE ? OR t.city ILIKE ? OR t.age_group ILIKE ? OR t.sport ILIKE ?)");
		const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
		args.push(like, like, like, like, like);
	}
	const rows = await all<ListingRow>(
		`SELECT t.id, t.name, t.sport, t.season, t.age_group, t.gender, t.level, t.city, t.about, t.color, t.recruiting,
		   c.name club_name,
		   (SELECT COUNT(*) FROM roster r WHERE r.team_id = t.id) roster_count,
		   (SELECT string_agg(u.name, ', ' ORDER BY u.name) FROM team_staff s JOIN users u ON u.id = s.user_id WHERE s.team_id = t.id AND s.role = 'coach') coaches
		 FROM teams t LEFT JOIN clubs c ON c.id = t.club_id
		 WHERE ${where.join(' AND ')}
		 ORDER BY t.recruiting DESC, t.sport, t.age_group NULLS LAST, t.name
		 LIMIT 100`,
		...args
	);
	const mine = await myPlayerIds(user);
	const teamIds = rows.map((r) => r.id);
	const onRoster = mine.length && teamIds.length
		? await all<{ team_id: string; player_id: string }>(
				`SELECT team_id, player_id FROM roster WHERE team_id IN (${inList(teamIds)}) AND player_id IN (${inList(mine)})`,
				...teamIds,
				...mine
			)
		: [];
	const requests = mine.length && teamIds.length
		? await all<{ team_id: string; player_id: string; status: JoinRequest['status'] }>(
				`SELECT DISTINCT ON (team_id, player_id) team_id, player_id, status FROM join_requests
				 WHERE team_id IN (${inList(teamIds)}) AND player_id IN (${inList(mine)}) ORDER BY team_id, player_id, created_at DESC`,
				...teamIds,
				...mine
			)
		: [];
	const sports = await all<{ sport: string; n: number }>(
		`SELECT sport, COUNT(*)::int n FROM teams WHERE listed = 1 AND archived = 0 GROUP BY sport ORDER BY n DESC, sport`
	);
	return {
		teams: rows.map(
			(t): DiscoverTeam => ({
				id: t.id,
				name: t.name,
				sport: t.sport,
				season: t.season,
				ageGroup: t.age_group,
				gender: t.gender,
				level: t.level,
				city: t.city,
				about: t.about,
				color: t.color,
				clubName: t.club_name,
				recruiting: !!t.recruiting,
				rosterCount: Number(t.roster_count),
				coaches: t.coaches ? t.coaches.split(', ') : [],
				myPlayerIds: onRoster.filter((r) => r.team_id === t.id).map((r) => r.player_id),
				requests: requests.filter((r) => r.team_id === t.id).map((r) => ({ playerId: r.player_id, status: r.status }))
			})
		),
		sports: sports.map((s) => ({ id: s.sport, label: sportInfo(s.sport).label, count: Number(s.n) }))
	};
}

/** A guardian asks for some of their players to join a listed team. */
export async function requestToJoin(user: SessionUser, teamId: string, input: { playerIds?: unknown; message?: unknown }) {
	if (!isGuardian(user)) throw forbidden('Ask a parent or guardian to send the request');
	requireNotSuspended(user);
	const team = await get<{ name: string; listed: number; recruiting: number; archived: number }>('SELECT name, listed, recruiting, archived FROM teams WHERE id = ?', teamId);
	if (!team || !team.listed || team.archived) throw notFound('Team not found');
	if (!team.recruiting) throw badRequest(`${team.name} isn't taking new players right now`);
	const playerIds = Array.isArray(input.playerIds) ? input.playerIds.filter((p): p is string => typeof p === 'string') : [];
	if (!playerIds.length) throw badRequest('Choose who wants to join');
	const mine = new Set(await myPlayerIds(user));
	const message = typeof input.message === 'string' && input.message.trim() ? input.message.trim().slice(0, 500) : null;
	const names: string[] = [];
	await tx(async () => {
		for (const pid of playerIds) {
			if (!mine.has(pid)) throw forbidden('You can only ask for players in your household');
			if (await get('SELECT 1 FROM roster WHERE team_id = ? AND player_id = ?', teamId, pid)) continue;
			if (await get("SELECT 1 FROM join_requests WHERE team_id = ? AND player_id = ? AND status = 'pending'", teamId, pid)) continue;
			await run(
				'INSERT INTO join_requests (id, team_id, player_id, requested_by, message, created_at) VALUES (?, ?, ?, ?, ?, ?)',
				id('jrq'),
				teamId,
				pid,
				user.id,
				message,
				now()
			);
			names.push((await get<{ first_name: string }>('SELECT first_name FROM players WHERE id = ?', pid))!.first_name);
		}
	});
	if (names.length) {
		const staff = (await all<{ user_id: string }>('SELECT user_id FROM team_staff WHERE team_id = ?', teamId)).map((s) => s.user_id);
		await notify(staff, { kind: 'join_request', title: tl("{0}: request to join", [team.name]), body: tl("{0} asked for {1} to join.", [user.name, names.join(' & ')]) });
	}
	return { requested: names.length };
}

/** A guardian takes back a request that hasn't been answered. */
export async function withdrawRequest(user: SessionUser, teamId: string, playerId: string) {
	if (!isGuardian(user) || !(await myPlayerIds(user)).includes(playerId)) throw forbidden();
	await run(
		"UPDATE join_requests SET status = 'withdrawn', decided_by = ?, decided_at = ? WHERE team_id = ? AND player_id = ? AND status = 'pending'",
		user.id,
		now(),
		teamId,
		playerId
	);
}

/** Open requests for a team, for its coaches and club directors. */
export async function listRequests(user: SessionUser, teamId: string): Promise<JoinRequest[]> {
	if (!(await canManageRoster(user, teamId))) throw forbidden();
	const rows = await all<{ id: string; player_id: string; first_name: string; last_name: string; birthdate: string; requested_by_name: string | null; message: string | null; status: JoinRequest['status']; created_at: string }>(
		`SELECT j.id, j.player_id, p.first_name, p.last_name, p.birthdate, u.name requested_by_name, j.message, j.status, j.created_at
		 FROM join_requests j JOIN players p ON p.id = j.player_id LEFT JOIN users u ON u.id = j.requested_by
		 WHERE j.team_id = ? AND j.status = 'pending' ORDER BY j.created_at`,
		teamId
	);
	return rows.map((r) => ({
		id: r.id,
		teamId,
		playerId: r.player_id,
		playerName: `${r.first_name} ${r.last_name}`,
		age: ageOn(r.birthdate),
		requestedBy: r.requested_by_name,
		message: r.message,
		status: r.status,
		createdAt: r.created_at
	}));
}

/** Accept (adds the player to the roster) or decline a request. */
export async function decideRequest(user: SessionUser, teamId: string, requestId: string, action: unknown) {
	if (action !== 'accept' && action !== 'decline') throw badRequest('action must be accept or decline');
	if (!(await canManageRoster(user, teamId))) throw forbidden();
	const r = await get<{ player_id: string; requested_by: string | null; status: string }>(
		'SELECT player_id, requested_by, status FROM join_requests WHERE id = ? AND team_id = ?',
		requestId,
		teamId
	);
	if (!r) throw notFound('Request not found');
	if (r.status !== 'pending') throw badRequest('That request was already answered');
	const team = (await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId))!;
	const player = (await get<{ first_name: string; household_id: string }>('SELECT first_name, household_id FROM players WHERE id = ?', r.player_id))!;
	await tx(async () => {
		await run(
			'UPDATE join_requests SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?',
			action === 'accept' ? 'accepted' : 'declined',
			user.id,
			now(),
			requestId
		);
		if (action === 'accept') await run('INSERT INTO roster (team_id, player_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', teamId, r.player_id, now());
	});
	if (action === 'accept') {
		await postSystemMessage(teamId, `${player.first_name} joined the team`);
		await syncTeamPlayerFees(teamId).catch((err) => console.error('[payments]', err));
	}
	const guardians = (await all<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND player_id IS NULL', player.household_id)).map((g) => g.id);
	await notify(guardians, {
		kind: 'join_decision',
		title: team.name,
		body: action === 'accept' ? tl('{0} is on the team. Their schedule is in Somos Sports now.', [player.first_name]) : tl("The coach couldn't take {0} this time.", [player.first_name])
	});
	return listRequests(user, teamId);
}
