import { all, get, run, now, id, tx, inviteCode } from './db.ts';
import { hashPassword, findUserByEmail, toSessionUser, type SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import {
	ageOn,
	canManageRoster,
	canManageSchedule,
	clubRoles,
	isGuardian,
	myPlayerIds,
	requireTeamAccess,
	teamAccess,
	visibleTeamIds,
	type ClubRole
} from './policy.ts';
import { createHousehold } from './households.ts';
import { postSystemMessage } from './chat.ts';
import type { Team, TeamSummary } from '../types.ts';

interface TeamRow {
	id: string;
	club_id: string | null;
	club_name: string | null;
	name: string;
	sport: string;
	season: string;
	age_group: string | null;
	color: string;
	timezone: string;
	roster_count: number;
}

const TEAM_SELECT = `SELECT t.*, c.name club_name, (SELECT COUNT(*) FROM roster r WHERE r.team_id = t.id) roster_count
	FROM teams t LEFT JOIN clubs c ON c.id = t.club_id`;

const TEAM_COLORS = ['#0f766e', '#1d4ed8', '#b91c1c', '#7e22ce', '#c2410c', '#15803d', '#be185d', '#0369a1'];

function summary(user: SessionUser, t: TeamRow): TeamSummary {
	const mine = myPlayerIds(user);
	const onTeam = mine.length
		? all<{ player_id: string }>(
				`SELECT player_id FROM roster WHERE team_id = ? AND player_id IN (${mine.map(() => '?').join(',')})`,
				t.id,
				...mine
			).map((r) => r.player_id)
		: [];
	return {
		id: t.id,
		name: t.name,
		sport: t.sport,
		season: t.season,
		ageGroup: t.age_group,
		color: t.color,
		clubId: t.club_id,
		clubName: t.club_name,
		access: teamAccess(user, t.id)!,
		canManage: canManageSchedule(user, t.id),
		myPlayerIds: onTeam,
		rosterCount: t.roster_count
	};
}

export function listTeams(user: SessionUser): TeamSummary[] {
	const ids = visibleTeamIds(user);
	if (!ids.length) return [];
	return all<TeamRow>(
		`${TEAM_SELECT} WHERE t.id IN (${ids.map(() => '?').join(',')}) AND t.archived = 0 ORDER BY t.name`,
		...ids
	).map((t) => summary(user, t));
}

function currentInvite(teamId: string, kind: 'team_family' | 'team_staff') {
	return get<{ code: string }>(
		'SELECT code FROM invites WHERE team_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1',
		teamId,
		kind
	)?.code ?? null;
}

export function getTeam(user: SessionUser, teamId: string): Team {
	requireTeamAccess(user, teamId);
	const t = get<TeamRow>(`${TEAM_SELECT} WHERE t.id = ?`, teamId)!;
	const manage = canManageRoster(user, teamId);
	const isStaff = canManageSchedule(user, teamId);
	return {
		...summary(user, t),
		timezone: t.timezone,
		roster: all<{ player_id: string; first_name: string; last_name: string; jersey: string | null; position: string | null; birthdate: string; household_id: string }>(
			`SELECT p.id player_id, p.first_name, p.last_name, r.jersey, r.position, p.birthdate, p.household_id
			 FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ? ORDER BY p.first_name`,
			teamId
		).map((r) => ({
			playerId: r.player_id,
			firstName: r.first_name,
			lastName: isStaff ? r.last_name : r.last_name.charAt(0) + '.',
			jersey: r.jersey,
			position: r.position,
			age: isStaff ? ageOn(r.birthdate) : 0,
			guardians: all<{ id: string; name: string }>(
				'SELECT id, name FROM users WHERE household_id = ? AND player_id IS NULL',
				r.household_id
			)
		})),
		staff: all<{ user_id: string; name: string; role: 'coach' | 'manager' }>(
			'SELECT s.user_id, u.name, s.role FROM team_staff s JOIN users u ON u.id = s.user_id WHERE s.team_id = ? ORDER BY s.role, u.name',
			teamId
		).map((s) => ({ userId: s.user_id, name: s.name, role: s.role })),
		familyInviteCode: manage ? currentInvite(teamId, 'team_family') : null,
		staffInviteCode: manage ? currentInvite(teamId, 'team_staff') : null
	};
}

function createInvite(user: SessionUser, teamId: string, kind: 'team_family' | 'team_staff', role: string | null = null) {
	const code = inviteCode();
	run(
		'INSERT INTO invites (code, kind, team_id, role, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
		code,
		kind,
		teamId,
		role,
		user.id,
		now()
	);
	return code;
}

export function createTeam(
	user: SessionUser,
	input: { name: string; sport: string; season: string; ageGroup?: string | null; color?: string; timezone?: string; clubId?: string | null; role?: 'coach' | 'manager' }
) {
	if (!input.name?.trim() || !input.sport?.trim() || !input.season?.trim()) throw badRequest('name, sport and season are required');
	if (input.clubId && !clubRoles(user.id, input.clubId).some((r) => r === 'owner' || r === 'director'))
		throw forbidden('Only club owners and directors can add teams to a club');
	if (user.playerId && !isGuardian(user)) throw forbidden('Players cannot create teams');
	const teamId = id('team');
	const count = get<{ n: number }>('SELECT COUNT(*) n FROM teams')!.n;
	tx(() => {
		run(
			`INSERT INTO teams (id, club_id, name, sport, season, age_group, color, timezone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			teamId,
			input.clubId ?? null,
			input.name.trim(),
			input.sport.trim().toLowerCase(),
			input.season.trim(),
			input.ageGroup ?? null,
			input.color ?? TEAM_COLORS[count % TEAM_COLORS.length],
			input.timezone ?? 'America/Los_Angeles',
			now()
		);
		run('INSERT INTO team_staff (team_id, user_id, role) VALUES (?, ?, ?)', teamId, user.id, input.role ?? 'coach');
		for (const [kind, name] of [
			['team', 'Team chat'],
			['parents', 'Parents'],
			['announcements', 'Announcements']
		])
			run('INSERT INTO channels (id, team_id, kind, name, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', id('chn'), teamId, kind, name, user.id, now());
		createInvite(user, teamId, 'team_family');
		createInvite(user, teamId, 'team_staff', 'coach');
	});
	return getTeam(user, teamId);
}

export function updateTeam(user: SessionUser, teamId: string, input: { name?: string; season?: string; ageGroup?: string | null; color?: string; archived?: boolean }) {
	if (!canManageRoster(user, teamId)) throw forbidden();
	const cols: Record<string, string> = { name: 'name', season: 'season', ageGroup: 'age_group', color: 'color' };
	for (const [k, col] of Object.entries(cols)) {
		const v = (input as Record<string, string | null | undefined>)[k];
		if (v !== undefined) run(`UPDATE teams SET ${col} = ? WHERE id = ?`, v, teamId);
	}
	if (input.archived !== undefined) run('UPDATE teams SET archived = ? WHERE id = ?', input.archived ? 1 : 0, teamId);
	return getTeam(user, teamId);
}

export function rotateInvite(user: SessionUser, teamId: string, kind: 'family' | 'staff') {
	if (!canManageRoster(user, teamId)) throw forbidden();
	const k = kind === 'staff' ? 'team_staff' : 'team_family';
	run('DELETE FROM invites WHERE team_id = ? AND kind = ?', teamId, k);
	createInvite(user, teamId, k, kind === 'staff' ? 'coach' : null);
	return getTeam(user, teamId);
}

export function updateRosterEntry(user: SessionUser, teamId: string, playerId: string, input: { jersey?: string | null; position?: string | null }) {
	if (!canManageRoster(user, teamId)) throw forbidden();
	if (input.jersey !== undefined) run('UPDATE roster SET jersey = ? WHERE team_id = ? AND player_id = ?', input.jersey, teamId, playerId);
	if (input.position !== undefined) run('UPDATE roster SET position = ? WHERE team_id = ? AND player_id = ?', input.position, teamId, playerId);
	return getTeam(user, teamId);
}

export function removeFromRoster(user: SessionUser, teamId: string, playerId: string) {
	const isFamily = myPlayerIds(user).includes(playerId) && isGuardian(user);
	if (!canManageRoster(user, teamId) && !isFamily) throw forbidden();
	run('DELETE FROM roster WHERE team_id = ? AND player_id = ?', teamId, playerId);
}

export function removeStaff(user: SessionUser, teamId: string, staffUserId: string) {
	if (!canManageRoster(user, teamId)) throw forbidden();
	const remaining = get<{ n: number }>('SELECT COUNT(*) n FROM team_staff WHERE team_id = ? AND user_id != ?', teamId, staffUserId)!.n;
	if (remaining === 0) throw badRequest('A team needs at least one coach or manager');
	run('DELETE FROM team_staff WHERE team_id = ? AND user_id = ?', teamId, staffUserId);
}

// ---------- Invites ----------

interface InviteRow {
	code: string;
	kind: 'team_family' | 'team_staff' | 'household';
	team_id: string | null;
	household_id: string | null;
	role: string | null;
	expires_at: string | null;
}

function findInvite(code: string) {
	const inv = get<InviteRow>('SELECT * FROM invites WHERE code = ?', code.trim().toUpperCase());
	if (!inv || (inv.expires_at && inv.expires_at < now())) throw notFound('That invite code is not valid');
	return inv;
}

export function previewInvite(code: string) {
	const inv = findInvite(code);
	if (inv.kind === 'household') {
		const h = get<{ name: string }>('SELECT name FROM households WHERE id = ?', inv.household_id!)!;
		return { kind: inv.kind, name: h.name };
	}
	const t = get<{ name: string; sport: string; season: string }>('SELECT name, sport, season FROM teams WHERE id = ?', inv.team_id!)!;
	return { kind: inv.kind, name: t.name, sport: t.sport, season: t.season, teamId: inv.team_id };
}

/**
 * Accept an invite as a signed-in user.
 *  - team_family: add the chosen household players to the roster.
 *  - team_staff: become a coach/manager.
 *  - household: join as a co-guardian (only if you aren't already in one with kids).
 */
export function acceptInvite(user: SessionUser, code: string, playerIds: string[] = []) {
	const inv = findInvite(code);
	if (inv.kind === 'team_staff') {
		if (user.playerId && !isGuardian(user)) throw forbidden('Players cannot join as staff');
		run('INSERT OR IGNORE INTO team_staff (team_id, user_id, role) VALUES (?, ?, ?)', inv.team_id!, user.id, inv.role ?? 'coach');
		postSystemMessage(inv.team_id!, `${user.name} joined as ${inv.role ?? 'coach'}`);
		return { teamId: inv.team_id };
	}
	if (inv.kind === 'team_family') {
		if (!isGuardian(user)) throw forbidden('Ask a guardian to add you to the team');
		const mine = new Set(myPlayerIds(user));
		if (!playerIds.length) throw badRequest('Choose which players are joining the team');
		const names: string[] = [];
		tx(() => {
			for (const pid of playerIds) {
				if (!mine.has(pid)) throw forbidden('You can only add players from your household');
				const res = run('INSERT OR IGNORE INTO roster (team_id, player_id, joined_at) VALUES (?, ?, ?)', inv.team_id!, pid, now());
				if (res.changes) names.push(get<{ first_name: string }>('SELECT first_name FROM players WHERE id = ?', pid)!.first_name);
			}
		});
		if (names.length) postSystemMessage(inv.team_id!, `${names.join(' & ')} joined the team`);
		return { teamId: inv.team_id };
	}
	// household
	if (user.playerId) throw forbidden('Players cannot join another household');
	if (user.householdId === inv.household_id) return { householdId: inv.household_id };
	if (user.householdId) {
		const kids = get<{ n: number }>('SELECT COUNT(*) n FROM players WHERE household_id = ?', user.householdId)!.n;
		if (kids > 0) throw badRequest('You already belong to a household with players. Remove them first or ask a guardian to merge households.');
		const others = get<{ n: number }>('SELECT COUNT(*) n FROM users WHERE household_id = ? AND id != ?', user.householdId, user.id)!.n;
		const old = user.householdId;
		run('UPDATE users SET household_id = ? WHERE id = ?', inv.household_id!, user.id);
		if (others === 0) run('DELETE FROM households WHERE id = ?', old);
	} else {
		run('UPDATE users SET household_id = ? WHERE id = ?', inv.household_id!, user.id);
	}
	return { householdId: inv.household_id };
}

// ---------- Accounts ----------

export function signup(input: { name: string; email: string; password: string; householdName?: string; inviteCode?: string }) {
	if (!input.name?.trim()) throw badRequest('Name is required');
	if (!input.email?.includes('@')) throw badRequest('A valid email is required');
	if (!input.password || input.password.length < 8) throw badRequest('Password must be at least 8 characters');
	if (findUserByEmail(input.email)) throw badRequest('An account with that email already exists');
	const invite = input.inviteCode ? findInvite(input.inviteCode) : null;
	const userId = id('usr');
	tx(() => {
		const householdId =
			invite?.kind === 'household'
				? invite.household_id!
				: createHousehold(input.householdName?.trim() || `${input.name.trim().split(' ').slice(-1)[0]} family`);
		run(
			'INSERT INTO users (id, email, password_hash, name, household_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
			userId,
			input.email.trim(),
			hashPassword(input.password),
			input.name.trim(),
			householdId,
			now()
		);
	});
	const row = get<{ id: string; email: string; name: string; household_id: string | null; player_id: string | null }>(
		'SELECT id, email, name, household_id, player_id FROM users WHERE id = ?',
		userId
	)!;
	const user = toSessionUser(row);
	// Staff invites can be redeemed at signup; family invites need players first.
	if (invite?.kind === 'team_staff') acceptInvite(user, input.inviteCode!);
	return user;
}

// ---------- Clubs ----------

export function createClub(user: SessionUser, name: string) {
	if (!name?.trim()) throw badRequest('Club name is required');
	if (user.playerId && !isGuardian(user)) throw forbidden();
	const clubId = id('club');
	tx(() => {
		run('INSERT INTO clubs (id, name, created_at) VALUES (?, ?, ?)', clubId, name.trim(), now());
		run("INSERT INTO club_roles (club_id, user_id, role) VALUES (?, ?, 'owner')", clubId, user.id);
	});
	return clubOverview(user, clubId);
}

export function myClubs(user: SessionUser) {
	return all<{ id: string; name: string; roles: string }>(
		`SELECT c.id, c.name, GROUP_CONCAT(cr.role) roles FROM clubs c JOIN club_roles cr ON cr.club_id = c.id
		 WHERE cr.user_id = ? GROUP BY c.id ORDER BY c.name`,
		user.id
	).map((c) => ({ id: c.id, name: c.name, roles: c.roles.split(',') as ClubRole[] }));
}

export function clubOverview(user: SessionUser, clubId: string) {
	const roles = clubRoles(user.id, clubId);
	if (!roles.length) throw notFound('Club not found');
	const club = get<{ id: string; name: string; rankings_enabled: number }>('SELECT * FROM clubs WHERE id = ?', clubId)!;
	const teams = all<TeamRow & { staff_names: string | null; upcoming: number }>(
		`${TEAM_SELECT.replace(
			'FROM teams t',
			`, (SELECT GROUP_CONCAT(u.name, ', ') FROM team_staff s JOIN users u ON u.id = s.user_id WHERE s.team_id = t.id) staff_names,
			 (SELECT COUNT(*) FROM events e WHERE e.team_id = t.id AND e.starts_at >= ? AND e.status = 'scheduled') upcoming
			 FROM teams t`
		)} WHERE t.club_id = ? AND t.archived = 0 ORDER BY t.name`,
		now(),
		clubId
	);
	const totals = get<{ players: number; coaches: number; events: number }>(
		`SELECT (SELECT COUNT(DISTINCT r.player_id) FROM roster r JOIN teams t ON t.id = r.team_id WHERE t.club_id = ?) players,
		        (SELECT COUNT(DISTINCT s.user_id) FROM team_staff s JOIN teams t ON t.id = s.team_id WHERE t.club_id = ?) coaches,
		        (SELECT COUNT(*) FROM events e JOIN teams t ON t.id = e.team_id WHERE t.club_id = ? AND e.starts_at >= ? AND e.status = 'scheduled') events`,
		clubId,
		clubId,
		clubId,
		now()
	)!;
	return {
		id: club.id,
		name: club.name,
		roles,
		rankingsEnabled: !!club.rankings_enabled,
		totals: { teams: teams.length, ...totals },
		teams: teams.map((t) => ({
			id: t.id,
			name: t.name,
			sport: t.sport,
			season: t.season,
			ageGroup: t.age_group,
			color: t.color,
			rosterCount: t.roster_count,
			staff: t.staff_names,
			upcomingEvents: t.upcoming
		})),
		staff: all<{ user_id: string; name: string; email: string; role: string }>(
			`SELECT cr.user_id, u.name, u.email, cr.role FROM club_roles cr JOIN users u ON u.id = cr.user_id WHERE cr.club_id = ? ORDER BY cr.role`,
			clubId
		).map((s) => ({ userId: s.user_id, name: s.name, email: s.email, role: s.role }))
	};
}

export function addClubRole(user: SessionUser, clubId: string, email: string, role: ClubRole) {
	if (!clubRoles(user.id, clubId).includes('owner')) throw forbidden('Only the club owner can assign club roles');
	if (!['owner', 'director', 'registrar', 'treasurer', 'scheduler'].includes(role)) throw badRequest('Unknown role');
	const target = findUserByEmail(email);
	if (!target) throw notFound('No account with that email. Ask them to sign up first.');
	if (target.player_id) throw badRequest('Players cannot hold club roles');
	run('INSERT OR IGNORE INTO club_roles (club_id, user_id, role) VALUES (?, ?, ?)', clubId, target.id, role);
	return clubOverview(user, clubId);
}

export { hashPassword };
