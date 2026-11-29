/**
 * Who can see and change what. Every API route goes through these checks;
 * the clients only use the flags the API returns to hide buttons.
 *
 * Rules from the proposal:
 *  - Under 13: parent-managed profile, or a restricted login after verified
 *    parental consent. See schedule and stats; no messaging.
 *  - 13–17: own login linked to the household. Team chat and RSVPs; guardians
 *    can see their activity.
 *  - 18+: everything a guardian can do.
 *  - No adult can privately message a minor. A guardian is always copied.
 */
import { all, get, inList } from './db.ts';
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

export interface PlayerRow {
	id: string;
	household_id: string;
	first_name: string;
	last_name: string;
	birthdate: string;
	color: string;
	consent_verified: number;
	consent_verified_at: string | null;
	consent_method: string | null;
}

export function playerRow(playerId: string) {
	return get<PlayerRow>('SELECT * FROM players WHERE id = ?', playerId);
}

/** The age tier of the person signed in. Guardians and staff are adults. */
export function userTier(user: SessionUser): Tier {
	if (!user.playerId || !user.birthdate) return 'adult';
	return tierForAge(ageOn(user.birthdate));
}

export async function tierOfUserId(userId: string): Promise<Tier> {
	const row = await get<{ birthdate: string | null }>(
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

export function canMessage(user: SessionUser) {
	return userTier(user) !== 'child' && !isSuspended(user);
}

/** Suspended by Somos Sports staff: no chat, posting or joining teams until it lifts. Paying what's owed still works. */
export function isSuspended(user: SessionUser) {
	return !!user.suspendedUntil && user.suspendedUntil > new Date().toISOString();
}

export function requireNotSuspended(user: SessionUser) {
	if (isSuspended(user)) throw forbidden('Your account is suspended, so you can’t do this right now. You can still pay anything you owe.');
}

/** Rides are arranged by adults: guardians and staff. */
export function canDrive(user: SessionUser) {
	return userTier(user) === 'adult';
}

export async function householdPlayerIds(householdId: string) {
	return (await all<{ id: string }>('SELECT id FROM players WHERE household_id = ?', householdId)).map((r) => r.id);
}

/** Guardian logins for a player's household (never the player themself). */
export async function guardianIdsForPlayer(playerId: string) {
	return (
		await all<{ id: string }>(
			`SELECT u.id FROM users u JOIN players p ON p.household_id = u.household_id
			 WHERE p.id = ? AND u.player_id IS NULL`,
			playerId
		)
	).map((r) => r.id);
}

/** The players this user can see and act for: their household's kids, or themself. */
export async function myPlayerIds(user: SessionUser): Promise<string[]> {
	if (isGuardian(user) && user.householdId) return householdPlayerIds(user.householdId);
	return user.playerId ? [user.playerId] : [];
}

export async function clubRoles(userId: string, clubId: string): Promise<ClubRole[]> {
	return (await all<{ role: ClubRole }>('SELECT role FROM club_roles WHERE user_id = ? AND club_id = ?', userId, clubId)).map(
		(r) => r.role
	);
}

export async function teamStaffRole(userId: string, teamId: string) {
	return (await get<{ role: 'coach' | 'manager' }>('SELECT role FROM team_staff WHERE user_id = ? AND team_id = ?', userId, teamId))
		?.role;
}

export async function teamAccess(user: SessionUser, teamId: string): Promise<TeamAccess | null> {
	const team = await get<{ club_id: string | null }>('SELECT club_id FROM teams WHERE id = ?', teamId);
	if (!team) return null;
	if (await teamStaffRole(user.id, teamId)) return 'staff';
	if (team.club_id) {
		const roles = await clubRoles(user.id, team.club_id);
		if (roles.some((r) => r === 'owner' || r === 'director' || r === 'scheduler')) return 'club';
	}
	const players = await myPlayerIds(user);
	if (players.length) {
		const onRoster = await get<{ n: number }>(
			`SELECT COUNT(*) n FROM roster WHERE team_id = ? AND player_id IN (${inList(players)})`,
			teamId,
			...players
		);
		if (onRoster && onRoster.n > 0) return user.playerId && !isGuardian(user) ? 'player' : 'family';
	}
	return null;
}

export async function requireTeamAccess(user: SessionUser, teamId: string): Promise<TeamAccess> {
	const access = await teamAccess(user, teamId);
	if (!access) throw notFound('Team not found');
	return access;
}

/** Coaches, managers, and club owners/directors/schedulers can edit the schedule. */
export async function canManageSchedule(user: SessionUser, teamId: string) {
	const a = await teamAccess(user, teamId);
	return a === 'staff' || a === 'club';
}

export async function requireScheduleManager(user: SessionUser, teamId: string) {
	await requireTeamAccess(user, teamId);
	if (!(await canManageSchedule(user, teamId))) throw forbidden('Only coaches, team managers and club schedulers can do that');
}

export async function canManageRoster(user: SessionUser, teamId: string) {
	if (await teamStaffRole(user.id, teamId)) return true;
	const team = await get<{ club_id: string | null }>('SELECT club_id FROM teams WHERE id = ?', teamId);
	return !!team?.club_id && (await clubRoles(user.id, team.club_id)).some((r) => r === 'owner' || r === 'director');
}

/** Every team the user can see. */
export async function visibleTeamIds(user: SessionUser): Promise<string[]> {
	const players = await myPlayerIds(user);
	return (
		await all<{ id: string }>(
			`SELECT team_id id FROM team_staff WHERE user_id = ?
			 UNION SELECT t.id FROM teams t JOIN club_roles cr ON cr.club_id = t.club_id
			   WHERE cr.user_id = ? AND cr.role IN ('owner','director','scheduler')
			 UNION SELECT team_id FROM roster WHERE player_id IN (${inList(players)})`,
			user.id,
			user.id,
			...players
		)
	).map((r) => r.id);
}

/**
 * Can this user RSVP for this player? Guardians can for their household's
 * kids. A player can for themself from age 13.
 */
export async function canRsvpFor(user: SessionUser, playerId: string) {
	if (user.playerId === playerId) return userTier(user) !== 'child';
	if (!isGuardian(user)) return false;
	const p = await playerRow(playerId);
	return !!p && user.householdId === p.household_id;
}

/** Synchronous version when the household of each player is already known. */
export function canRsvpForPlayerIn(user: SessionUser, playerId: string, playerHouseholdId: string) {
	if (user.playerId === playerId) return userTier(user) !== 'child';
	return isGuardian(user) && user.householdId === playerHouseholdId;
}
