import { localeOf, withLocale } from './locale.ts';
import { all, get, run, now, id, tx, inviteCode } from './db.ts';
import {
	hashPassword,
	findUserByEmail,
	issueToken,
	peekToken,
	consumeToken,
	normalizeEmail,
	validEmail,
	passwordProblem,
	type SessionUser
} from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { ageOn, isGuardian, tierForAge, userTier, canMessage, type PlayerRow } from './policy.ts';
import { sendEmail, consentRequest, consentConfirmed } from './email.ts';
import type { Household, Player, User } from '../types.ts';
import { isAppIcon } from '../appicons.ts';

export const KID_COLORS = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#4d7c0f'];

export async function publicUser(user: SessionUser): Promise<User> {
	const prefs = (await get<{ notify_changes: number; notify_chat: number; notify_reminders: number; app_icon: string }>(
		'SELECT notify_changes, notify_chat, notify_reminders, app_icon FROM users WHERE id = ?',
		user.id
	))!;
	return {
		id: user.id,
		email: user.email,
		name: user.name,
		householdId: user.householdId,
		playerId: user.playerId,
		emailVerified: user.emailVerified,
		tier: userTier(user),
		isGuardian: isGuardian(user),
		canMessage: canMessage(user),
		locale: user.locale ?? null,
		preferences: {
			notifyChanges: !!prefs.notify_changes,
			notifyChat: !!prefs.notify_chat,
			notifyReminders: !!prefs.notify_reminders
		},
		appIcon: prefs.app_icon
	};
}

async function pendingConsent(playerId: string) {
	return !!(await get(
		`SELECT 1 FROM auth_tokens WHERE kind = 'consent' AND used_at IS NULL AND expires_at > ? AND (data::json->>'playerId') = ?`,
		now(),
		playerId
	));
}

export async function toPlayer(p: PlayerRow): Promise<Player> {
	const age = ageOn(p.birthdate);
	const login = await get<{ email: string }>('SELECT email FROM users WHERE player_id = ?', p.id);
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
		consentPending: !login && age < 13 ? await pendingConsent(p.id) : false,
		teams: await all<{ id: string; name: string; sport: string; jersey: string | null }>(
			`SELECT t.id, t.name, t.sport, r.jersey FROM roster r JOIN teams t ON t.id = r.team_id
			 WHERE r.player_id = ? AND t.archived = 0 ORDER BY t.name`,
			p.id
		)
	};
}

async function playerDto(playerId: string) {
	return toPlayer((await get<PlayerRow>('SELECT * FROM players WHERE id = ?', playerId))!);
}

export async function getHousehold(user: SessionUser): Promise<Household> {
	if (!user.householdId) throw notFound('You are not in a household yet');
	const h = (await get<{ id: string; name: string }>('SELECT id, name FROM households WHERE id = ?', user.householdId))!;
	const players = await all<PlayerRow>('SELECT * FROM players WHERE household_id = ? ORDER BY birthdate', h.id);
	return {
		id: h.id,
		name: h.name,
		guardians: await all<{ id: string; name: string; email: string; phone: string | null }>(
			'SELECT id, name, email, phone FROM users WHERE household_id = ? AND player_id IS NULL ORDER BY created_at',
			h.id
		),
		players: await Promise.all(players.map(toPlayer))
	};
}

export async function createHousehold(name: string) {
	const hid = id('hh');
	await run('INSERT INTO households (id, name, created_at) VALUES (?, ?, ?)', hid, name.slice(0, 100), now());
	return hid;
}

async function requireGuardianOf(user: SessionUser, playerId: string) {
	const p = await get<PlayerRow>('SELECT * FROM players WHERE id = ?', playerId);
	if (!p || p.household_id !== user.householdId) throw notFound('Player not found');
	if (!isGuardian(user)) throw forbidden('Only guardians can manage players');
	// An adult sibling with their own login manages only themself, not the younger kids.
	if (user.playerId && user.playerId !== playerId) throw forbidden('Only a parent or guardian can manage other players');
	return p;
}

function validBirthdate(s: unknown) {
	if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) return false;
	const year = Number(s.slice(0, 4));
	return year >= 1900 && Date.parse(s) <= Date.now();
}

const clean = (s: string, max = 100) => s.trim().slice(0, max);

export async function addPlayer(user: SessionUser, input: { firstName: string; lastName?: string; birthdate: string; color?: string }) {
	if (!user.householdId || !isGuardian(user) || user.playerId) throw forbidden('Only guardians can add players');
	if (!input.firstName?.trim()) throw badRequest('firstName is required');
	if (!validBirthdate(input.birthdate)) throw badRequest('birthdate must be a past date, YYYY-MM-DD');
	if (input.color !== undefined && !/^#[0-9a-f]{6}$/i.test(input.color)) throw badRequest('color must be #rrggbb');
	const count = (await get<{ n: number }>('SELECT COUNT(*) n FROM players WHERE household_id = ?', user.householdId))!.n;
	if (count >= 20) throw badRequest('A household can have at most 20 players');
	const household = (await get<{ name: string }>('SELECT name FROM households WHERE id = ?', user.householdId))!;
	const pid = id('ply');
	await run(
		`INSERT INTO players (id, household_id, first_name, last_name, birthdate, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		pid,
		user.householdId,
		clean(input.firstName),
		clean(input.lastName ?? household.name.replace(/ (family|household)$/i, '')),
		input.birthdate,
		input.color ?? KID_COLORS[count % KID_COLORS.length],
		now()
	);
	return playerDto(pid);
}

export async function updatePlayer(
	user: SessionUser,
	playerId: string,
	input: { firstName?: string; lastName?: string; birthdate?: string; color?: string }
) {
	const p = await requireGuardianOf(user, playerId);
	if (input.birthdate !== undefined && !validBirthdate(input.birthdate)) throw badRequest('birthdate must be a past date, YYYY-MM-DD');
	if (input.color !== undefined && !/^#[0-9a-f]{6}$/i.test(input.color)) throw badRequest('color must be #rrggbb');
	// Moving a birthday must not slip a child's login past the consent rule.
	if (input.birthdate !== undefined && ageOn(input.birthdate) < 13 && ageOn(p.birthdate) >= 13) {
		if (await get('SELECT 1 FROM users WHERE player_id = ?', playerId))
			throw badRequest('Remove this player’s login first: players under 13 need parental consent for a login');
	}
	const cols: Record<string, string> = { firstName: 'first_name', lastName: 'last_name', birthdate: 'birthdate', color: 'color' };
	for (const [k, col] of Object.entries(cols)) {
		const v = (input as Record<string, string | undefined>)[k];
		if (v !== undefined) await run(`UPDATE players SET ${col} = ? WHERE id = ?`, clean(v), playerId);
	}
	return playerDto(playerId);
}

export async function removePlayer(user: SessionUser, playerId: string) {
	await requireGuardianOf(user, playerId);
	await run('DELETE FROM players WHERE id = ?', playerId);
}

interface PendingLogin {
	playerId: string;
	email: string;
	passwordHash: string;
}

/**
 * Give a player their own login.
 *  - 13+: created straight away.
 *  - Under 13: needs verified parental consent (COPPA). We email the
 *    guardian a direct notice with a consent link ("email plus"); the login
 *    is only created when they confirm, and a follow-up email lets them
 *    revoke it. Returns the player with consentPending = true.
 */
export async function createPlayerLogin(
	user: SessionUser,
	playerId: string,
	input: { email: string; password: string; parentalConsent?: boolean },
	origin: string
) {
	const p = await requireGuardianOf(user, playerId);
	const age = ageOn(p.birthdate);
	if (!validEmail(input.email)) throw badRequest('A valid email is required');
	const problem = passwordProblem(input.password);
	if (problem) throw badRequest(problem);
	if (await findUserByEmail(input.email)) throw badRequest('That email is already in use');
	if (await get('SELECT 1 FROM users WHERE player_id = ?', playerId)) throw badRequest('This player already has a login');
	const passwordHash = await hashPassword(input.password);

	if (age < 13) {
		if (!input.parentalConsent)
			throw badRequest('Players under 13 need verified parental consent before they can have a login');
		if (!user.emailVerified)
			throw forbidden('Confirm your own email address first: we send the consent request there');
		// One pending request per player.
		await run(
			`UPDATE auth_tokens SET used_at = ? WHERE kind = 'consent' AND used_at IS NULL AND (data::json->>'playerId') = ?`,
			now(),
			playerId
		);
		const pending: PendingLogin = { playerId, email: normalizeEmail(input.email), passwordHash };
		const token = await issueToken(user.id, 'consent', pending);
		await sendEmail(
			withLocale(await localeOf(user.id), () => consentRequest(user.email, user.name, p.first_name, pending.email, `${origin}/consent/${token}`, `${origin}/privacy#children`))
		);
		return playerDto(playerId);
	}

	await run(
		`INSERT INTO users (id, email, email_verified_at, password_hash, name, household_id, player_id, created_at)
		 VALUES (?, ?, NULL, ?, ?, ?, ?, ?)`,
		id('usr'),
		normalizeEmail(input.email),
		passwordHash,
		`${p.first_name} ${p.last_name}`,
		p.household_id,
		playerId,
		now()
	);
	return playerDto(playerId);
}

/** What the consent page shows before the guardian confirms. */
export async function previewConsent(token: string) {
	const t = await peekToken<PendingLogin>(token, 'consent');
	if (!t) return null;
	const p = await get<PlayerRow>('SELECT * FROM players WHERE id = ?', t.data.playerId);
	const guardian = await get<{ name: string; household_id: string | null }>('SELECT name, household_id FROM users WHERE id = ?', t.userId);
	if (!p || !guardian || guardian.household_id !== p.household_id) return null;
	return { childName: p.first_name, childEmail: t.data.email, guardianName: guardian.name };
}

/** The guardian clicked "I consent" in the email: create the restricted login. */
export async function confirmConsent(token: string, origin: string) {
	const t = await peekToken<PendingLogin>(token, 'consent');
	if (!t) throw notFound('This consent link has expired or was already used');
	const p = await get<PlayerRow>('SELECT * FROM players WHERE id = ?', t.data.playerId);
	const guardian = await get<{ id: string; name: string; email: string; household_id: string | null }>(
		'SELECT id, name, email, household_id FROM users WHERE id = ?',
		t.userId
	);
	if (!p || !guardian || guardian.household_id !== p.household_id) throw notFound('This consent link is no longer valid');
	if (await findUserByEmail(t.data.email)) throw badRequest('That email is already in use. Create the login again with another email.');
	if (await get('SELECT 1 FROM users WHERE player_id = ?', p.id)) throw badRequest(`${p.first_name} already has a login`);

	await tx(async () => {
		if (!(await consumeToken(t.tokenHash))) throw notFound('This consent link was already used');
		await run(
			`UPDATE players SET consent_verified = 1, consent_verified_at = ?, consent_method = 'email_plus', consent_by = ? WHERE id = ?`,
			now(),
			guardian.id,
			p.id
		);
		await run(
			`INSERT INTO users (id, email, password_hash, name, household_id, player_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id('usr'),
			t.data.email,
			t.data.passwordHash,
			`${p.first_name} ${p.last_name}`,
			p.household_id,
			p.id,
			now()
		);
	});
	const revoke = await issueToken(guardian.id, 'consent_revoke', { playerId: p.id });
	await sendEmail(withLocale(await localeOf(guardian.id), () => consentConfirmed(guardian.email, guardian.name, p.first_name, `${origin}/consent/revoke/${revoke}`)));
	return { childName: p.first_name };
}

async function withdrawConsent(playerId: string) {
	await tx(async () => {
		await run('DELETE FROM users WHERE player_id = ?', playerId);
		await run(
			'UPDATE players SET consent_verified = 0, consent_verified_at = NULL, consent_method = NULL, consent_by = NULL WHERE id = ?',
			playerId
		);
	});
}

/** Revoke from the link in the confirmation email (no sign-in needed). */
export async function revokeConsentByToken(token: string) {
	const t = await peekToken<{ playerId: string }>(token, 'consent_revoke');
	if (!t) throw notFound('This link has expired or was already used');
	const p = await get<PlayerRow>('SELECT * FROM players WHERE id = ?', t.data.playerId);
	await consumeToken(t.tokenHash);
	if (p && p.consent_verified) await withdrawConsent(p.id);
	return { childName: p?.first_name ?? 'your child' };
}

export async function removePlayerLogin(user: SessionUser, playerId: string) {
	const p = await requireGuardianOf(user, playerId);
	if (ageOn(p.birthdate) < 13) await withdrawConsent(playerId);
	else await run('DELETE FROM users WHERE player_id = ?', playerId);
	// Cancel any consent request still waiting in the guardian's inbox.
	await run(
		`UPDATE auth_tokens SET used_at = ? WHERE kind = 'consent' AND used_at IS NULL AND (data::json->>'playerId') = ?`,
		now(),
		playerId
	);
}

export async function createHouseholdInvite(user: SessionUser) {
	if (!user.householdId || !isGuardian(user) || user.playerId) throw forbidden('Only guardians can invite');
	if (!user.emailVerified) throw forbidden('Confirm your email address before inviting another guardian');
	const code = inviteCode();
	await run(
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
export async function teenActivity(user: SessionUser, playerId: string) {
	const p = await requireGuardianOf(user, playerId);
	const login = await get<{ id: string }>('SELECT id FROM users WHERE player_id = ?', playerId);
	const rsvps = await all<{ event_id: string; status: string; updated_at: string; team_name: string; starts_at: string; type: string; opponent: string | null }>(
		`SELECT r.event_id, r.status, r.updated_at, t.name team_name, e.starts_at, e.type, e.opponent
		 FROM rsvps r JOIN events e ON e.id = r.event_id JOIN teams t ON t.id = e.team_id
		 WHERE r.player_id = ? AND r.responded_by = ? ORDER BY r.updated_at DESC LIMIT 30`,
		playerId,
		login?.id ?? ''
	);
	const messages = login
		? await all<{ id: string; body: string; created_at: string; channel_name: string; channel_id: string; kind: string }>(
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

export async function updatePreferences(
	user: SessionUser,
	input: { notifyChanges?: boolean; notifyChat?: boolean; notifyReminders?: boolean; name?: string; phone?: string | null; appIcon?: unknown }
) {
	if (input.appIcon !== undefined) {
		if (!isAppIcon(input.appIcon)) throw badRequest('Pick one of the app icons');
		await run('UPDATE users SET app_icon = ? WHERE id = ?', input.appIcon, user.id);
	}
	if (input.notifyChanges !== undefined) await run('UPDATE users SET notify_changes = ? WHERE id = ?', input.notifyChanges ? 1 : 0, user.id);
	if (input.notifyChat !== undefined) await run('UPDATE users SET notify_chat = ? WHERE id = ?', input.notifyChat ? 1 : 0, user.id);
	if (input.notifyReminders !== undefined) await run('UPDATE users SET notify_reminders = ? WHERE id = ?', input.notifyReminders ? 1 : 0, user.id);
	if (input.name?.trim()) await run('UPDATE users SET name = ? WHERE id = ?', clean(input.name), user.id);
	if (input.phone !== undefined) await run('UPDATE users SET phone = ? WHERE id = ?', input.phone ? clean(input.phone, 40) : null, user.id);
}

// ---------- Guardians: removing, leaving, cancelling invites ----------

/** A guardian takes someone out of the family (a co-guardian added by mistake, or no longer welcome). */
export async function removeGuardian(user: SessionUser, guardianId: string) {
	if (!user.householdId || !isGuardian(user) || user.playerId) throw forbidden('Only guardians can do this');
	if (guardianId === user.id) throw badRequest('To take yourself out, use Leave this family');
	const g = await get<{ household_id: string | null; player_id: string | null; name: string }>('SELECT household_id, player_id, name FROM users WHERE id = ?', guardianId);
	if (!g || g.household_id !== user.householdId || g.player_id) throw notFound('Guardian not found');
	// They keep their login, in a family of their own with no kids.
	await run('UPDATE users SET household_id = ? WHERE id = ?', await createHousehold(`${g.name.split(' ').slice(-1)[0]} family`), guardianId);
	return getHousehold(user);
}

/** Leave this family (another guardian stays with the kids). */
export async function leaveHousehold(user: SessionUser) {
	if (!user.householdId || user.playerId) throw forbidden('Only guardians can do this');
	const others = Number((await get<{ n: number }>('SELECT COUNT(*) n FROM users WHERE household_id = ? AND id != ? AND player_id IS NULL', user.householdId, user.id))!.n);
	const kids = Number((await get<{ n: number }>('SELECT COUNT(*) n FROM players WHERE household_id = ?', user.householdId))!.n);
	if (kids > 0 && others === 0) throw badRequest('You’re the only guardian. Invite another guardian before you leave, or remove the kids first.');
	await run('UPDATE users SET household_id = ? WHERE id = ?', await createHousehold(`${user.name.split(' ').slice(-1)[0]} family`), user.id);
	return { ok: true };
}

/** Unused co-guardian invite codes stop working (family links from coaches are left alone). */
export async function cancelHouseholdInvites(user: SessionUser) {
	if (!user.householdId || !isGuardian(user) || user.playerId) throw forbidden('Only guardians can do this');
	await run("DELETE FROM invites WHERE household_id = ? AND kind = 'household' AND code NOT IN (SELECT code FROM family_links)", user.householdId);
	return { ok: true };
}

