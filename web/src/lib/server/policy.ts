/**
 * Who can see and change what. Every API route goes through these checks;
 * the clients only use the flags the API returns to hide buttons.
 *
 * Rules from the proposal:
 *  - Under 13: parent-managed profile, or a restricted login after verifiable
 *    parental consent. See schedule and stats; no messaging.
 *  - 13–17: own login linked to the household. Team chat and RSVPs; guardians
 *    can see their activity.
 *  - 18+: everything a guardian can do.
 *  - No adult can privately message a minor. A guardian is always copied.
 */
import { all, get } from './db.ts';
import type { SessionUser } from './auth.ts';
import { forbidden, notFound } from './errors.ts';

export type Tier = 'child' | 'teen' | 'adult';
export type ClubRole = 'owner' | 'director' | 'registrar' | 'treasurer' | 'scheduler';
export type TeamAccess = 'staff' | 'club' | 'family' | 'player';

export function ageOn(birthdate: string, on = new Date()) {
	const [y, m, d] = birthdate.split('-').map(Number);
	let age = on.getUTCFullYear() - y;
	const beforeBirthday = on.getUTCMonth() + 1 < m || (on.getUTCMonth() + 1 === m && on.getUTCDate() < d);
	if (beforeBirthday) age -= 1;
	return age;
}

export function tierForAge(age: number): Tier {
	if (age < 13) return 'child';
	if (age < 18) return 'teen';
	return 'adult';
}

interface PlayerRow {
	id: string;
	household_id: string;
	birthdate: string;
	first_name: string;
	consent_verified: number;
}

export function playerRow(playerId: string) {
	return get<PlayerRow>('SELECT * FROM players WHERE id = ?', playerId);
}

/** The age tier of the person signed in. Guardians and staff are adults. */
export function userTier(user: SessionUser): Tier {
	if (!user.playerId) return 'adult';
	const p = playerRow(user.playerId);
	return p ? tierForAge(ageOn(p.birthdate)) : 'adult';
}

export function tierOfUserId(userId: string): Tier {
	const row = get<{ birthdate: string | null }>(
		'SELECT p.birthdate FROM users u LEFT JOIN players p ON p.id = u.player_id WHERE u.id = ?',
		userId
	);
	return row?.birthdate ? tierForAge(ageOn(row.birthdate)) : 'adult';
}

/** Guardians act for the household. An adult (18+) player counts as one too. */
export function isGuardian(user: SessionUser) {
	if (!user.householdId) return false;
	return !user.playerId || userTier(user) === 'adult';
}

export function householdPlayerIds(householdId: string) {
	return all<{ id: string }>('SELECT id FROM players WHERE household_id = ?', householdId).map((r) => r.id);
}

/** Guardian logins for a player's household (never the player themself). */
export function guardianIdsForPlayer(playerId: string) {
	return all<{ id: string }>(
		`SELECT u.id FROM users u JOIN players p ON p.household_id = u.household_id
		 WHERE p.id = ? AND u.player_id IS NULL`,
		playerId
	).map((r) => r.id);
}

/** The players this user can see and act for: their household's kids, or themself. */
export function myPlayerIds(user: SessionUser): string[] {
	if (isGuardian(user) && user.householdId) return householdPlayerIds(user.householdId);
	return user.playerId ? [user.playerId] : [];
}

export function clubRoles(userId: string, clubId: string): ClubRole[] {
	return all<{ role: ClubRole }>('SELECT role FROM club_roles WHERE user_id = ? AND club_id = ?', userId, clubId).map(
		(r) => r.role
	);
}

export function teamStaffRole(userId: string, teamId: string) {
	return get<{ role: 'coach' | 'manager' }>('SELECT role FROM team_staff WHERE user_id = ? AND team_id = ?', userId, teamId)
		?.role;
}

export function teamAccess(user: SessionUser, teamId: string): TeamAccess | null {
	const team = get<{ club_id: string | null }>('SELECT club_id FROM teams WHERE id = ?', teamId);
	if (!team) return null;
	if (teamStaffRole(user.id, teamId)) return 'staff';
	if (team.club_id) {
		const roles = clubRoles(user.id, team.club_id);
		if (roles.some((r) => r === 'owner' || r === 'director' || r === 'scheduler')) return 'club';
	}
	const players = myPlayerIds(user);
	if (players.length) {
		const placeholders = players.map(() => '?').join(',');
		const onRoster = get<{ n: number }>(
			`SELECT COUNT(*) n FROM roster WHERE team_id = ? AND player_id IN (${placeholders})`,
			teamId,
			...players
		);
		if (onRoster && onRoster.n > 0) return user.playerId && !isGuardian(user) ? 'player' : 'family';
	}
	return null;
}

export function requireTeamAccess(user: SessionUser, teamId: string): TeamAccess {
	const access = teamAccess(user, teamId);
	if (!access) throw notFound('Team not found');
	return access;
}

/** Coaches, managers, and club owners/directors/schedulers can edit the schedule. */
export function canManageSchedule(user: SessionUser, teamId: string) {
	const a = teamAccess(user, teamId);
	return a === 'staff' || a === 'club';
}

export function requireScheduleManager(user: SessionUser, teamId: string) {
	requireTeamAccess(user, teamId);
	if (!canManageSchedule(user, teamId)) throw forbidden('Only coaches, team managers and club schedulers can do that');
}

export function canManageRoster(user: SessionUser, teamId: string) {
	if (teamStaffRole(user.id, teamId)) return true;
	const team = get<{ club_id: string | null }>('SELECT club_id FROM teams WHERE id = ?', teamId);
	return !!team?.club_id && clubRoles(user.id, team.club_id).some((r) => r === 'owner' || r === 'director');
}

/** Every team the user can see, with how they're related to it. */
export function visibleTeamIds(user: SessionUser): string[] {
	const players = myPlayerIds(user);
	const placeholders = players.map(() => '?').join(',') || "''";
	return all<{ id: string }>(
		`SELECT team_id id FROM team_staff WHERE user_id = ?
		 UNION SELECT t.id FROM teams t JOIN club_roles cr ON cr.club_id = t.club_id
		   WHERE cr.user_id = ? AND cr.role IN ('owner','director','scheduler')
		 UNION SELECT team_id FROM roster WHERE player_id IN (${placeholders})`,
		user.id,
		user.id,
		...players
	).map((r) => r.id);
}

/**
 * Can this user RSVP for this player? Guardians can for their household's
 * kids. A player can for themself from age 13.
 */
export function canRsvpFor(user: SessionUser, playerId: string) {
	const p = playerRow(playerId);
	if (!p) return false;
	if (isGuardian(user) && user.householdId === p.household_id) return true;
	return user.playerId === playerId && userTier(user) !== 'child';
}

export function canMessage(user: SessionUser) {
	return userTier(user) !== 'child';
}

/** Rides are arranged by adults: guardians and staff. */
export function canDrive(user: SessionUser) {
	return userTier(user) === 'adult';
}
