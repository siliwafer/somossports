/**
 * Account lifecycle: sign-up, email verification, password reset and
 * change, data export, and account deletion.
 */
import { localeOf, withLocale } from './locale.ts';
import { all, get, run, now, id, tx } from './db.ts';
import {
	hashPassword,
	verifyPassword,
	findUserByEmail,
	loadUser,
	issueToken,
	peekToken,
	consumeToken,
	revokeTokens,
	destroyAllSessions,
	normalizeEmail,
	validEmail,
	passwordProblem,
	type SessionUser
} from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { sendEmail, verifyEmail as verifyEmailTemplate, resetPassword as resetTemplate, passwordChanged } from './email.ts';
import { createHousehold } from './households.ts';
import { acceptInvite, findInvite, guardianJoined } from './teams.ts';
import { claimLinkAtSignup, isFamilyLinkCode, linkOnVerify } from './links.ts';

/**
 * Public sign-up can be switched off (SOMOSSPORTS_SIGNUPS_CLOSED=1) while production isn't ready
 * for new users. Existing accounts still sign in, and guardians can still create their kids' logins.
 */
// TEAMLEDGER_SIGNUPS_CLOSED is the pre-rename name, still set on production.
export const signupsOpen = () => !(process.env.SOMOSSPORTS_SIGNUPS_CLOSED || process.env.TEAMLEDGER_SIGNUPS_CLOSED);

export async function signup(
	input: { name: string; email: string; password: string; householdName?: string; inviteCode?: string; acceptTerms?: boolean },
	origin: string
) {
	const name = typeof input.name === 'string' ? input.name.trim().slice(0, 100) : '';
	if (!name) throw badRequest('Name is required');
	if (!validEmail(input.email)) throw badRequest('A valid email is required');
	const problem = passwordProblem(input.password);
	if (problem) throw badRequest(problem);
	if (await findUserByEmail(input.email)) throw badRequest('An account with that email already exists. Try signing in or resetting your password.');
	const invite = input.inviteCode ? await findInvite(input.inviteCode) : null;
	// While sign-ups are closed, people invited by a coach, a club or their family can still join.
	if (!signupsOpen() && !invite) throw forbidden("We're not taking new accounts yet. Sign-ups open soon.");
	const userId = id('usr');
	const passwordHash = await hashPassword(input.password);
	// A family link joins the kids' household only once the email is confirmed (links.ts).
	const familyLink = invite?.kind === 'household' && (await isFamilyLinkCode(invite.code));
	await tx(async () => {
		const householdId =
			invite?.kind === 'household' && !familyLink
				? invite.household_id!
				: await createHousehold(input.householdName?.trim() || `${name.split(' ').slice(-1)[0]} family`);
		await run(
			'INSERT INTO users (id, email, password_hash, name, household_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
			userId,
			normalizeEmail(input.email),
			passwordHash,
			name,
			householdId,
			now()
		);
	});
	const user = (await loadUser(userId))!;
	// Staff invites can be redeemed at signup; family invites need players first.
	if (invite?.kind === 'team_staff') await acceptInvite(user, input.inviteCode!);
	if (familyLink) await claimLinkAtSignup(user, invite!.code);
	else if (invite?.kind === 'household') await guardianJoined(user, invite.code, invite.household_id!);
	await sendVerification(user, origin).catch((err) => console.error('[signup] verification email failed', err));
	return user;
}

// ---------- Email verification ----------

export async function sendVerification(user: SessionUser, origin: string) {
	if (user.emailVerified) return { sent: false };
	await revokeTokens(user.id, 'verify_email');
	const token = await issueToken(user.id, 'verify_email', { email: user.email });
	await sendEmail(withLocale(await localeOf(user.id), () => verifyEmailTemplate(user.email, user.name, `${origin}/verify/${token}`)));
	return { sent: true };
}

export async function confirmEmail(token: string) {
	const t = await peekToken<{ email: string }>(token, 'verify_email');
	if (!t) throw notFound('This link has expired or was already used');
	const user = await loadUser(t.userId);
	// The address must not have changed since the link was sent.
	if (!user || normalizeEmail(user.email) !== normalizeEmail(t.data.email)) throw notFound('This link is no longer valid');
	await consumeToken(t.tokenHash);
	await run('UPDATE users SET email_verified_at = ? WHERE id = ? AND email_verified_at IS NULL', now(), user.id);
	// Families a coach imported for this address link themselves now we know it's theirs.
	await linkOnVerify((await loadUser(user.id))!).catch((err) => console.error('[verify] linking families failed', err));
	return { email: user.email };
}

// ---------- Passwords ----------

/** Always succeeds from the caller's point of view, so it can't be used to find accounts. */
export async function requestPasswordReset(email: string, origin: string) {
	if (!validEmail(email)) return;
	const row = await findUserByEmail(email);
	if (!row) return;
	await revokeTokens(row.id, 'reset_password');
	const token = await issueToken(row.id, 'reset_password');
	await sendEmail(withLocale(await localeOf(row.id), () => resetTemplate(row.email, row.name, `${origin}/reset/${token}`)));
}

export async function checkResetToken(token: string) {
	return !!(await peekToken(token, 'reset_password'));
}

export async function resetPassword(token: string, password: string, origin: string) {
	const problem = passwordProblem(password);
	if (problem) throw badRequest(problem);
	const t = await peekToken(token, 'reset_password');
	if (!t) throw notFound('This reset link has expired or was already used. Ask for a new one.');
	if (!(await consumeToken(t.tokenHash))) throw notFound('This reset link was already used');
	const hash = await hashPassword(password);
	// Following the emailed link proves the address, so it counts as verified.
	await run(
		'UPDATE users SET password_hash = ?, password_changed_at = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?',
		hash,
		now(),
		now(),
		t.userId
	);
	await destroyAllSessions(t.userId);
	const user = (await loadUser(t.userId))!;
	await sendEmail(withLocale(await localeOf(user.id), () => passwordChanged(user.email, user.name, `${origin}/forgot`))).catch(() => {});
	return user;
}

export async function changePassword(user: SessionUser, current: string, next: string, keepToken: string | null, origin: string) {
	const row = await get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', user.id);
	if (!row || typeof current !== 'string' || !(await verifyPassword(current, row.password_hash))) throw forbidden('Your current password is wrong');
	const problem = passwordProblem(next);
	if (problem) throw badRequest(problem);
	await run('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?', await hashPassword(next), now(), user.id);
	// Sign out other devices; keep this one.
	await destroyAllSessions(user.id, keepToken ?? undefined);
	await sendEmail(withLocale(await localeOf(user.id), () => passwordChanged(user.email, user.name, `${origin}/forgot`))).catch(() => {});
}

// ---------- Your data ----------

/**
 * Everything we hold about this account (and, for a guardian, their
 * household's children), as JSON. Covers access requests under COPPA,
 * GDPR and US state privacy laws.
 */
export async function exportData(user: SessionUser) {
	const account = await get<Record<string, unknown>>(
		`SELECT id, email, email_verified_at, name, phone, household_id, player_id, notify_changes, notify_chat,
		        notify_reminders, created_at, password_changed_at FROM users WHERE id = ?`,
		user.id
	);
	const guardian = !user.playerId && user.householdId;
	const household = guardian ? await get('SELECT * FROM households WHERE id = ?', user.householdId) : null;
	const players = guardian
		? await all<{ id: string }>(
				`SELECT id, first_name, last_name, birthdate, color, consent_verified, consent_verified_at, consent_method, created_at
				 FROM players WHERE household_id = ?`,
				user.householdId
			)
		: [];
	// Every player this account may act for: a guardian's kids, or a player login's own record.
	const playerIds = guardian ? players.map((p) => p.id) : user.playerId ? [user.playerId] : [];
	const ph = playerIds.length ? playerIds.map(() => '?').join(',') : 'NULL';
	return {
		exportedAt: now(),
		account,
		household,
		guardians: guardian
			? await all('SELECT id, name, email FROM users WHERE household_id = ? AND player_id IS NULL', user.householdId)
			: [],
		players,
		playerLogins: playerIds.length ? await all(`SELECT id, email, name, player_id, created_at FROM users WHERE player_id IN (${ph})`, ...playerIds) : [],
		teams: playerIds.length
			? await all(`SELECT r.player_id, t.name team, t.sport, t.season, r.jersey, r.position, r.joined_at FROM roster r JOIN teams t ON t.id = r.team_id WHERE r.player_id IN (${ph})`, ...playerIds)
			: [],
		rsvps: playerIds.length ? await all(`SELECT * FROM rsvps WHERE player_id IN (${ph})`, ...playerIds) : [],
		attendance: playerIds.length ? await all(`SELECT * FROM attendance WHERE player_id IN (${ph})`, ...playerIds) : [],
		coaching: await all('SELECT s.role, t.name team, t.season FROM team_staff s JOIN teams t ON t.id = s.team_id WHERE s.user_id = ?', user.id),
		clubRoles: await all('SELECT cr.role, c.name club FROM club_roles cr JOIN clubs c ON c.id = cr.club_id WHERE cr.user_id = ?', user.id),
		ridesOffered: await all('SELECT event_id, direction, seats, note, created_at FROM rides WHERE driver_id = ?', user.id),
		messagesSent: await all(
			`SELECT m.id, m.channel_id, c.name channel, m.body, m.created_at FROM messages m JOIN channels c ON c.id = m.channel_id
			 WHERE m.sender_id = ? ORDER BY m.seq`,
			user.id
		),
		calendarLinks: await all('SELECT id, name, scope, scope_id, alarm_minutes, last_fetched_at, created_at FROM calendar_feeds WHERE user_id = ?', user.id),
		notifications: await all('SELECT kind, title, body, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at', user.id),
		devices: await all('SELECT platform, updated_at FROM devices WHERE user_id = ?', user.id),
		ownPlayer: !guardian && user.playerId ? await get('SELECT id, first_name, last_name, birthdate, created_at FROM players WHERE id = ?', user.playerId) : null,
		payments: user.householdId
			? await all(
					`SELECT c.title, c.kind, p.amount_cents, p.charged_cents, p.status, p.method, p.paid_at, p.player_id FROM payments p JOIN charges c ON c.id = p.charge_id WHERE p.household_id = ?`,
					user.householdId
				)
			: [],
		formsSigned: playerIds.length ? await all(`SELECT f.title, r.player_id, r.answers, r.signed_name, r.signed_at FROM form_responses r JOIN forms f ON f.id = r.form_id WHERE r.player_id IN (${ph})`, ...playerIds) : [],
		playerProfiles: playerIds.length ? await all(`SELECT player_id, email, phone, school, grad_date, gpa, instagram, photo_at, updated_at FROM player_profiles WHERE player_id IN (${ph})`, ...playerIds) : [],
		profileShares: playerIds.length ? await all(`SELECT s.player_id, t.name team, s.created_at FROM profile_shares s JOIN teams t ON t.id = s.team_id WHERE s.player_id IN (${ph})`, ...playerIds) : [],
		scoutLinks: playerIds.length ? await all(`SELECT player_id, recipient_name, recipient_org, recipient_email, include, views, expires_at, revoked_at, created_at FROM share_links WHERE player_id IN (${ph})`, ...playerIds) : [],
		subOffers: playerIds.length ? await all(`SELECT player_id, status, message, created_at FROM sub_offers WHERE player_id IN (${ph})`, ...playerIds) : [],
		subAvailability: playerIds.length ? await all(`SELECT player_id, available, sports, positions, city, updated_at FROM sub_availability WHERE player_id IN (${ph})`, ...playerIds) : [],
		freeAgentSignups: playerIds.length ? await all(`SELECT player_id, division_id, status, created_at FROM free_agents WHERE player_id IN (${ph})`, ...playerIds) : [],
		ticketOrders: await all('SELECT ticket_event_id, buyer_name, buyer_email, status, charged_cents, created_at, paid_at FROM ticket_orders WHERE buyer_user_id = ? OR lower(buyer_email) = ?', user.id, user.email.toLowerCase())
	};
}

/**
 * Permanently delete this account (password required). For the last guardian
 * of a household, the household and its children's profiles go too. Messages
 * stay in team chats but show no sender; direct conversations lose this member.
 * Teams with no coach left stay with their club (if any) or can be re-claimed
 * by another staff invite.
 */
export async function deleteAccount(user: SessionUser, password: string) {
	const row = await get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', user.id);
	if (!row || typeof password !== 'string' || !(await verifyPassword(password, row.password_hash))) throw forbidden('Your password is wrong');
	await removeAccount(user);
}

/** The deletion itself: by the person (above, with their password) or by Somos Sports staff on request. */
export async function removeAccount(user: SessionUser) {
	await tx(async () => {
		if (user.householdId && !user.playerId) {
			const others = (await get<{ n: number }>(
				'SELECT COUNT(*) n FROM users WHERE household_id = ? AND player_id IS NULL AND id != ?',
				user.householdId,
				user.id
			))!.n;
			if (others === 0) {
				// Last guardian: the children's profiles and logins go with the household.
				await run('DELETE FROM users WHERE player_id IN (SELECT id FROM players WHERE household_id = ?)', user.householdId);
				await run('DELETE FROM households WHERE id = ?', user.householdId);
			}
		}
		await run('DELETE FROM users WHERE id = ?', user.id);
		// Direct conversations nobody is left in.
		await run(
			`DELETE FROM channels c WHERE c.kind = 'direct'
			 AND (SELECT COUNT(*) FROM channel_members cm WHERE cm.channel_id = c.id AND cm.reason = 'member') < 2`
		);
	});
}
