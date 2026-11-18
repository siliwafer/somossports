import { all, get, run, now, id, tx, inviteCode } from './db.ts';
import { hashPassword, findUserByEmail, type SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { ageOn, isGuardian, tierForAge, tierOfUserId, userTier, canMessage } from './policy.ts';
import type { Household, Player, User } from '../types.ts';

export const KID_COLORS = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#4d7c0f'];

interface PlayerRow {
	id: string;
	household_id: string;
	first_name: string;
	last_name: string;
	birthdate: string;
	color: string;
	consent_verified: number;
}

export function publicUser(user: SessionUser): User {
	const prefs = get<{ notify_changes: number; notify_chat: number; notify_reminders: number }>(
		'SELECT notify_changes, notify_chat, notify_reminders FROM users WHERE id = ?',
		user.id
	)!;
	return {
		...user,
		tier: userTier(user),
		isGuardian: isGuardian(user),
		canMessage: canMessage(user),
		preferences: {
			notifyChanges: !!prefs.notify_changes,
			notifyChat: !!prefs.notify_chat,
			notifyReminders: !!prefs.notify_reminders
		}
	};
}

export function toPlayer(p: PlayerRow): Player {
	const age = ageOn(p.birthdate);
	const login = get<{ email: string }>('SELECT email FROM users WHERE player_id = ?', p.id);
	return {
		id: p.id,
		householdId: p.household_id,
		firstName: p.first_name,
		lastName: p.last_name,
		birthdate: p.birthdate,
		age,
		tier: tierForAge(age),
		color: p.color,
		hasLogin: !!login,
		loginEmail: login?.email ?? null,
		consentVerified: !!p.consent_verified,
		teams: all<{ id: string; name: string; sport: string; jersey: string | null }>(
			`SELECT t.id, t.name, t.sport, r.jersey FROM roster r JOIN teams t ON t.id = r.team_id
			 WHERE r.player_id = ? AND t.archived = 0 ORDER BY t.name`,
			p.id
		)
	};
}

export function getHousehold(user: SessionUser): Household {
	if (!user.householdId) throw notFound('You are not in a household yet');
	const h = get<{ id: string; name: string }>('SELECT id, name FROM households WHERE id = ?', user.householdId)!;
	return {
		id: h.id,
		name: h.name,
		guardians: all<{ id: string; name: string; email: string; phone: string | null }>(
			'SELECT id, name, email, phone FROM users WHERE household_id = ? AND player_id IS NULL ORDER BY created_at',
			h.id
		),
		players: all<PlayerRow>('SELECT * FROM players WHERE household_id = ? ORDER BY birthdate', h.id).map(toPlayer)
	};
}

export function createHousehold(name: string) {
	const hid = id('hh');
	run('INSERT INTO households (id, name, created_at) VALUES (?, ?, ?)', hid, name, now());
	return hid;
}

function requireGuardianOf(user: SessionUser, playerId: string) {
	const p = get<PlayerRow>('SELECT * FROM players WHERE id = ?', playerId);
	if (!p || p.household_id !== user.householdId) throw notFound('Player not found');
	if (!isGuardian(user)) throw forbidden('Only guardians can manage players');
	return p;
}

function validBirthdate(s: unknown) {
	return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

export function addPlayer(
	user: SessionUser,
	input: { firstName: string; lastName?: string; birthdate: string; color?: string }
) {
	if (!user.householdId || !isGuardian(user)) throw forbidden('Only guardians can add players');
	if (!input.firstName?.trim()) throw badRequest('firstName is required');
	if (!validBirthdate(input.birthdate)) throw badRequest('birthdate must be YYYY-MM-DD');
	const count = get<{ n: number }>('SELECT COUNT(*) n FROM players WHERE household_id = ?', user.householdId)!.n;
	const household = get<{ name: string }>('SELECT name FROM households WHERE id = ?', user.householdId)!;
	const pid = id('ply');
	run(
		`INSERT INTO players (id, household_id, first_name, last_name, birthdate, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		pid,
		user.householdId,
		input.firstName.trim(),
		(input.lastName ?? household.name.replace(/ (family|household)$/i, '')).trim(),
		input.birthdate,
		input.color ?? KID_COLORS[count % KID_COLORS.length],
		now()
	);
	return toPlayer(get<PlayerRow>('SELECT * FROM players WHERE id = ?', pid)!);
}

export function updatePlayer(
	user: SessionUser,
	playerId: string,
	input: { firstName?: string; lastName?: string; birthdate?: string; color?: string }
) {
	requireGuardianOf(user, playerId);
	if (input.birthdate !== undefined && !validBirthdate(input.birthdate)) throw badRequest('birthdate must be YYYY-MM-DD');
	if (input.color !== undefined && !/^#[0-9a-f]{6}$/i.test(input.color)) throw badRequest('color must be #rrggbb');
	const cols: Record<string, string> = { firstName: 'first_name', lastName: 'last_name', birthdate: 'birthdate', color: 'color' };
	for (const [k, col] of Object.entries(cols)) {
		const v = (input as Record<string, string | undefined>)[k];
		if (v !== undefined) run(`UPDATE players SET ${col} = ? WHERE id = ?`, v.trim(), playerId);
	}
	return toPlayer(get<PlayerRow>('SELECT * FROM players WHERE id = ?', playerId)!);
}

export function removePlayer(user: SessionUser, playerId: string) {
	requireGuardianOf(user, playerId);
	run('DELETE FROM players WHERE id = ?', playerId);
}

/**
 * Give a player their own login.
 *  - 13+: always allowed.
 *  - Under 13: only with verifiable parental consent, and the login is
 *    restricted (schedule and stats only; no messaging, no RSVPs).
 */
export function createPlayerLogin(
	user: SessionUser,
	playerId: string,
	input: { email: string; password: string; parentalConsent?: boolean }
) {
	const p = requireGuardianOf(user, playerId);
	const age = ageOn(p.birthdate);
	if (age < 13 && !input.parentalConsent)
		throw badRequest('Players under 13 need verifiable parental consent before they can have a login');
	if (!input.email?.includes('@')) throw badRequest('A valid email is required');
	if (!input.password || input.password.length < 8) throw badRequest('Password must be at least 8 characters');
	if (findUserByEmail(input.email)) throw badRequest('That email is already in use');
	if (get('SELECT 1 FROM users WHERE player_id = ?', playerId)) throw badRequest('This player already has a login');
	tx(() => {
		if (age < 13) run('UPDATE players SET consent_verified = 1 WHERE id = ?', playerId);
		run(
			`INSERT INTO users (id, email, password_hash, name, household_id, player_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id('usr'),
			input.email.trim(),
			hashPassword(input.password),
			`${p.first_name} ${p.last_name}`,
			p.household_id,
			playerId,
			now()
		);
	});
	return toPlayer(get<PlayerRow>('SELECT * FROM players WHERE id = ?', playerId)!);
}

export function removePlayerLogin(user: SessionUser, playerId: string) {
	requireGuardianOf(user, playerId);
	run('DELETE FROM users WHERE player_id = ?', playerId);
}

export function createHouseholdInvite(user: SessionUser) {
	if (!user.householdId || !isGuardian(user)) throw forbidden('Only guardians can invite');
	const code = inviteCode();
	run(
		`INSERT INTO invites (code, kind, household_id, created_by, expires_at, created_at) VALUES (?, 'household', ?, ?, ?, ?)`,
		code,
		user.householdId,
		user.id,
		new Date(Date.now() + 14 * 86400_000).toISOString(),
		now()
	);
	return { code, expiresInDays: 14 };
}

/**
 * What a teen has been doing, for their guardians: recent RSVPs and messages.
 * ("13–17: guardians can see their activity.")
 */
export function teenActivity(user: SessionUser, playerId: string) {
	const p = requireGuardianOf(user, playerId);
	const login = get<{ id: string }>('SELECT id FROM users WHERE player_id = ?', playerId);
	const rsvps = all<{ event_id: string; status: string; updated_at: string; team_name: string; starts_at: string; type: string; opponent: string | null }>(
		`SELECT r.event_id, r.status, r.updated_at, t.name team_name, e.starts_at, e.type, e.opponent
		 FROM rsvps r JOIN events e ON e.id = r.event_id JOIN teams t ON t.id = e.team_id
		 WHERE r.player_id = ? AND r.responded_by = ? ORDER BY r.updated_at DESC LIMIT 30`,
		playerId,
		login?.id ?? ''
	);
	const messages = login
		? all<{ id: string; body: string; created_at: string; channel_name: string; channel_id: string; kind: string }>(
				`SELECT m.id, m.body, m.created_at, c.name channel_name, c.id channel_id, c.kind FROM messages m
				 JOIN channels c ON c.id = m.channel_id WHERE m.sender_id = ? ORDER BY m.seq DESC LIMIT 50`,
				login.id
			)
		: [];
	return {
		player: { id: p.id, firstName: p.first_name, tier: tierForAge(ageOn(p.birthdate)) },
		hasLogin: !!login,
		rsvps: rsvps.map((r) => ({
			eventId: r.event_id,
			status: r.status,
			at: r.updated_at,
			label: `${r.team_name} ${r.type === 'game' && r.opponent ? `vs. ${r.opponent}` : r.type}`,
			startsAt: r.starts_at
		})),
		messages: messages.map((m) => ({ id: m.id, body: m.body, at: m.created_at, channelId: m.channel_id, channelName: m.channel_name, kind: m.kind }))
	};
}

export function updatePreferences(
	user: SessionUser,
	input: { notifyChanges?: boolean; notifyChat?: boolean; notifyReminders?: boolean; name?: string; phone?: string | null }
) {
	if (input.notifyChanges !== undefined) run('UPDATE users SET notify_changes = ? WHERE id = ?', input.notifyChanges ? 1 : 0, user.id);
	if (input.notifyChat !== undefined) run('UPDATE users SET notify_chat = ? WHERE id = ?', input.notifyChat ? 1 : 0, user.id);
	if (input.notifyReminders !== undefined) run('UPDATE users SET notify_reminders = ? WHERE id = ?', input.notifyReminders ? 1 : 0, user.id);
	if (input.name?.trim()) run('UPDATE users SET name = ? WHERE id = ?', input.name.trim(), user.id);
	if (input.phone !== undefined) run('UPDATE users SET phone = ? WHERE id = ?', input.phone, user.id);
}

export { tierOfUserId };
