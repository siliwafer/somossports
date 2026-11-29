/**
 * Linking imported families to real accounts.
 *
 * A roster import puts every player on the team straight away, each family's kids in a
 * household of their own that nobody has signed in to yet. Each family gets a link
 * (family_links) with a code, which doubles as a household invite:
 *
 *  - A parent who has no account follows the emailed link and signs up: they join that
 *    household, so their kids are already there. Signing up in the app without the link
 *    works too: once they confirm their email, families waiting for that address link
 *    themselves.
 *  - A parent who already has an account confirms in the app which of their kids is
 *    which (or that they're new), and the imported kids are merged into their household.
 *
 * Coaches see every family's state on the team's Families page and can fix an email,
 * send or resend the invite, or copy the link to share it some other way.
 */
import { all, get, run, now, id, inviteCode, tx } from './db.ts';
import { loadUser, type SessionUser } from './auth.ts';
import { KID_COLORS } from './households.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { canManageRoster, isGuardian } from './policy.ts';
import { notify } from './notify.ts';
import { localeOf, t, tl, withLocale } from './locale.ts';
import { sendEmail } from './email.ts';
import type { FamilyLink, FamilyLinkPreview, LinkStatus } from '../types.ts';
import { syncTeamPlayerFees } from './payments.ts';

interface LinkRow {
	id: string;
	team_id: string;
	household_id: string | null;
	code: string;
	guardian_name: string | null;
	guardian_email: string | null;
	players: string;
	status: LinkStatus;
	import_file_id: string | null;
	created_by: string | null;
	sent_at: string | null;
	send_count: number;
	linked_user_id: string | null;
	linked_at: string | null;
	created_at: string;
	updated_at: string;
}

interface LinkPlayer {
	id: string;
	firstName: string;
	lastName: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cleanEmail = (v: unknown) => {
	const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
	return e && EMAIL.test(e) && e.length <= 200 ? e : null;
};
const names = (ps: { firstName: string }[]) => ps.map((p) => p.firstName).join(' & ');

export const linkUrl = (origin: string, code: string) => `${origin}/link/${code}`;
/** A family link works for 90 days from when it was last sent. */
const linkExpiry = () => new Date(Date.now() + 90 * 86400_000).toISOString();

/**
 * Only the family it was meant for can use a link: a confirmed account with the email the coach
 * entered. A link with no email (the coach shared it by hand) is for whoever they gave it to.
 */
function blocked(user: SessionUser, r: { guardian_email: string | null }): string | null {
	if (!user.emailVerified) return t('Confirm your email first: open the link we emailed you, then come back to this page.');
	if (r.guardian_email && r.guardian_email !== user.email.toLowerCase()) return t('This link was sent to a different email address. Ask the coach to send it to yours.');
	return null;
}

// ---------- Made by a roster import ----------

/** One link per imported family; their kids are already in `householdId` and on the roster. */
export async function createFamilyLink(
	user: SessionUser,
	input: { teamId: string; householdId: string; guardianName: string | null; guardianEmail: string | null; players: LinkPlayer[]; importFileId?: string | null }
) {
	const code = inviteCode();
	// The code is also a household invite, so the sign-up form joins the family's household.
	await run("INSERT INTO invites (code, kind, household_id, created_by, expires_at, created_at) VALUES (?, 'household', ?, ?, ?, ?)", code, input.householdId, user.id, linkExpiry(), now());
	const linkId = id('lnk');
	await run(
		`INSERT INTO family_links (id, team_id, household_id, code, guardian_name, guardian_email, players, status, import_file_id, created_by, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 'unsent', ?, ?, ?, ?)`,
		linkId,
		input.teamId,
		input.householdId,
		code,
		input.guardianName?.slice(0, 100) || null,
		cleanEmail(input.guardianEmail),
		JSON.stringify(input.players),
		input.importFileId ?? null,
		user.id,
		now(),
		now()
	);
	return linkId;
}

// ---------- For coaches ----------

async function teamName(teamId: string) {
	return (await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId))?.name ?? '';
}

async function toLink(r: LinkRow, origin: string): Promise<FamilyLink> {
	const players: LinkPlayer[] =
		r.status === 'linked' || !r.household_id
			? JSON.parse(r.players)
			: (await all<{ id: string; first_name: string; last_name: string }>('SELECT id, first_name, last_name FROM players WHERE household_id = ? ORDER BY birthdate', r.household_id)).map((p) => ({
					id: p.id,
					firstName: p.first_name,
					lastName: p.last_name
				}));
	const linkedTo = r.linked_user_id ? await get<{ name: string }>('SELECT name FROM users WHERE id = ?', r.linked_user_id) : undefined;
	return {
		id: r.id,
		teamId: r.team_id,
		code: r.code,
		url: linkUrl(origin, r.code),
		guardianName: r.guardian_name,
		guardianEmail: r.guardian_email,
		players: players.map((p) => ({ firstName: p.firstName, lastName: p.lastName })),
		status: r.status,
		sentAt: r.sent_at,
		linkedName: linkedTo?.name ?? null,
		linkedAt: r.linked_at
	};
}

async function requireCoachLink(user: SessionUser, linkId: unknown) {
	const r = typeof linkId === 'string' ? await get<LinkRow>('SELECT * FROM family_links WHERE id = ?', linkId) : undefined;
	if (!r) throw notFound('Family not found');
	if (!(await canManageRoster(user, r.team_id))) throw forbidden('Only coaches can manage this team’s families');
	return r;
}

/** Every imported family on a team, the ones still to link first. */
export async function listLinks(user: SessionUser, teamId: string, origin: string) {
	if (!(await canManageRoster(user, teamId))) throw forbidden('Only coaches can see this team’s families');
	const rows = await all<LinkRow>(
		`SELECT * FROM family_links WHERE team_id = ?
		 ORDER BY CASE status WHEN 'unsent' THEN 0 WHEN 'invited' THEN 1 WHEN 'declined' THEN 2 ELSE 3 END, guardian_name, created_at`,
		teamId
	);
	const links = await Promise.all(rows.map((r) => toLink(r, origin)));
	return { teamName: await teamName(teamId), links };
}

/** Fix the guardian's name or email before (re)sending. */
export async function updateLink(user: SessionUser, linkId: unknown, input: { guardianName?: unknown; guardianEmail?: unknown }, origin: string) {
	const r = await requireCoachLink(user, linkId);
	if (r.status === 'linked') throw badRequest('This family is already linked');
	let email = r.guardian_email;
	if (input.guardianEmail !== undefined) {
		email = input.guardianEmail === '' || input.guardianEmail === null ? null : cleanEmail(input.guardianEmail);
		if (input.guardianEmail && !email) throw badRequest('Enter a valid email address');
	}
	const name = input.guardianName !== undefined ? (typeof input.guardianName === 'string' ? input.guardianName.trim().slice(0, 100) || null : null) : r.guardian_name;
	// A new address is someone new: they haven't been invited yet.
	const status = email !== r.guardian_email && r.status !== 'unsent' ? 'unsent' : r.status;
	await run('UPDATE family_links SET guardian_name = ?, guardian_email = ?, status = ?, updated_at = ? WHERE id = ?', name, email, status, now(), r.id);
	// A new address gets a new link: the one sent to the wrong address stops working.
	if (email !== r.guardian_email) {
		const code = inviteCode();
		await tx(async () => {
			await run('DELETE FROM invites WHERE code = ?', r.code);
			await run("INSERT INTO invites (code, kind, household_id, created_by, expires_at, created_at) VALUES (?, 'household', ?, ?, ?, ?)", code, r.household_id, user.id, linkExpiry(), now());
			await run('UPDATE family_links SET code = ? WHERE id = ?', code, r.id);
		});
	}
	return toLink((await get<LinkRow>('SELECT * FROM family_links WHERE id = ?', r.id))!, origin);
}

const RESEND_GAP_MS = 10 * 60_000;

async function deliver(from: SessionUser, r: LinkRow, origin: string) {
	if (!r.guardian_email) return false;
	if (!r.household_id) return false;
	// Sending it (again) gives the family another 90 days.
	await run('UPDATE invites SET expires_at = ? WHERE code = ?', linkExpiry(), r.code);
	const kids = (await all<{ first_name: string }>('SELECT first_name FROM players WHERE household_id = ? ORDER BY birthdate', r.household_id)).map((k) => ({ firstName: k.first_name }));
	const team = await teamName(r.team_id);
	const url = linkUrl(origin, r.code);
	const account = await get<{ id: string; email_verified_at: string | null }>('SELECT id, email_verified_at FROM users WHERE lower(email) = ?', r.guardian_email);
	if (account) {
		// In the parent's language, not the coach's.
		const lang = await localeOf(account.id);
		await sendEmail(withLocale(lang, () => ({
			to: r.guardian_email!,
			subject: t('{0} added {1} to {2}', [from.name, names(kids), team]),
			text: t('Confirm {0} is yours to see the team’s schedule, RSVP and chat in Somos Sports: {1}', [names(kids), url]),
			html: ''
		})));
		await notify([account.id], { kind: 'family_link', title: tl('{0} added {1} to {2}', [from.name, names(kids), team]), body: tl('Confirm they’re yours to link them to your family'), path: `/link/${r.code}` });
	} else {
		await sendEmail({
			to: r.guardian_email,
			subject: t('{0} added {1} to {2} on Somos Sports', [from.name, names(kids), team]),
			text: t('Create your login to see the schedule, RSVP and chat with the team. {0} will already be there: {1}\n\nAlready on Somos Sports with another email? Sign in with it from the same link.', [names(kids), url]),
			html: ''
		});
	}
	await run("UPDATE family_links SET status = 'invited', sent_at = ?, send_count = send_count + 1, updated_at = ? WHERE id = ?", now(), now(), r.id);
	return true;
}

/** Email one family (again). */
export async function sendLink(user: SessionUser, linkId: unknown, origin: string) {
	const r = await requireCoachLink(user, linkId);
	if (r.status === 'linked') throw badRequest('This family is already linked');
	if (!r.guardian_email) throw badRequest('Add an email address first, or copy the link and send it yourself');
	if (r.sent_at && Date.now() - Date.parse(r.sent_at) < RESEND_GAP_MS) throw badRequest('Sent a few minutes ago. Give them a little time before sending again.');
	if (r.send_count >= 5) throw badRequest('Sent 5 times already. Copy the link and send it to them yourself.');
	await deliver(user, r, origin);
	return toLink((await get<LinkRow>('SELECT * FROM family_links WHERE id = ?', r.id))!, origin);
}

/** Email every family on the team that has an address and hasn't been sent anything yet. */
export async function sendAllLinks(user: SessionUser, teamId: string, origin: string) {
	if (!(await canManageRoster(user, teamId))) throw forbidden('Only coaches can invite this team’s families');
	const rows = await all<LinkRow>("SELECT * FROM family_links WHERE team_id = ? AND status = 'unsent' AND guardian_email IS NOT NULL", teamId);
	let sent = 0;
	for (const r of rows) if (await deliver(user, r, origin).catch((err) => (console.error('[links] send failed', err), false))) sent++;
	return { sent, ...(await listLinks(user, teamId, origin)) };
}

/** Called by the roster import once it has made the families. */
export async function sendImportedLinks(user: SessionUser, linkIds: string[], origin: string) {
	let sent = 0;
	for (const lid of linkIds) {
		const r = await get<LinkRow>('SELECT * FROM family_links WHERE id = ?', lid);
		if (r && (await deliver(user, r, origin).catch((err) => (console.error('[links] send failed', err), false)))) sent++;
	}
	return sent;
}

// ---------- For parents ----------

async function linkByCode(code: unknown) {
	const c = typeof code === 'string' ? code.trim().toUpperCase() : '';
	const r = c && c.length < 20 ? await get<LinkRow>('SELECT * FROM family_links WHERE code = ?', c) : undefined;
	if (!r) throw notFound('This link isn’t valid. Ask the coach for a new one.');
	if (r.status !== 'linked') {
		const inv = await get<{ expires_at: string | null }>('SELECT expires_at FROM invites WHERE code = ?', r.code);
		if (!inv || (inv.expires_at && inv.expires_at < now())) throw notFound('This link has expired. Ask the coach to send it again.');
	}
	return r;
}

async function kidsIn(householdId: string | null) {
	if (!householdId) return [];
	return (await all<{ id: string; first_name: string; last_name: string; birthdate: string; color: string }>(
		'SELECT id, first_name, last_name, birthdate, color FROM players WHERE household_id = ? ORDER BY birthdate',
		householdId
	)).map((p) => ({ id: p.id, firstName: p.first_name, lastName: p.last_name, birthdate: p.birthdate, color: p.color }));
}

/** Same first name and birthday, or same birthday and first initial (Mike / Michael). */
function suggest(imported: { id: string; firstName: string; birthdate: string }[], mine: { id: string; firstName: string; birthdate: string }[]) {
	const out: Record<string, string | null> = {};
	const used = new Set<string>();
	const pick = (k: (typeof imported)[number], test: (m: (typeof mine)[number]) => boolean) => {
		const m = mine.find((m) => !used.has(m.id) && test(m));
		if (m) (out[k.id] = m.id), used.add(m.id);
		return !!m;
	};
	for (const k of imported) {
		out[k.id] = null;
		pick(k, (m) => m.birthdate === k.birthdate && m.firstName.toLowerCase() === k.firstName.toLowerCase()) ||
			pick(k, (m) => m.birthdate === k.birthdate && m.firstName[0]?.toLowerCase() === k.firstName[0]?.toLowerCase());
	}
	return out;
}

/** What the link is for. Signed out you see only first names; signed in, also your own kids to match them to. */
export async function previewLink(user: SessionUser | null, code: unknown): Promise<FamilyLinkPreview> {
	const r = await linkByCode(code);
	const team = await get<{ name: string; sport: string }>('SELECT name, sport FROM teams WHERE id = ?', r.team_id);
	const coach = r.created_by ? await get<{ name: string }>('SELECT name FROM users WHERE id = ?', r.created_by) : undefined;
	const imported = r.status === 'linked' ? [] : await kidsIn(r.household_id);
	const mine = user && user.householdId && user.householdId !== r.household_id ? await kidsIn(user.householdId) : [];
	// Last names and birthdays only for the family it was sent to.
	const why = user ? blocked(user, r) : t('Sign in or create your account first.');
	return {
		code: r.code,
		teamId: r.team_id,
		teamName: team?.name ?? '',
		sport: team?.sport ?? '',
		from: coach?.name ?? '',
		status: r.status,
		linkedToYou: !!user && r.linked_user_id === user.id,
		players: imported.map((p) => (user && !why ? { id: p.id, firstName: p.firstName, lastName: p.lastName, birthdate: p.birthdate } : { id: p.id, firstName: p.firstName, lastName: '', birthdate: '' })),
		yours: mine.map((p) => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, birthdate: p.birthdate, color: p.color })),
		suggested: suggest(imported, mine),
		canLink: !!user && !why && (isGuardian(user) || (!user.householdId && !user.playerId)),
		blockedReason: user ? why : null
	};
}

/**
 * Before the imported household goes, everything it owns moves to the family's real one: dues
 * and fee lines (a coach may have charged the team after the import) and game-video markers.
 * Where the family already owes the same unpaid line, the imported duplicate is dropped.
 */
async function moveHouseholdRecords(from: string, to: string) {
	await run(
		`DELETE FROM payments p WHERE p.household_id = ? AND p.status = 'due'
		   AND EXISTS (SELECT 1 FROM payments x WHERE x.household_id = ? AND x.charge_id = p.charge_id AND x.player_id IS NOT DISTINCT FROM p.player_id)`,
		from,
		to
	);
	await run('UPDATE payments SET household_id = ? WHERE household_id = ?', to, from);
	await run('UPDATE stream_markers SET household_id = ? WHERE household_id = ?', to, from);
}

/** Move what an imported placeholder player has onto the real one, then drop the placeholder. */
async function mergePlayer(from: string, to: string) {
	await run(
		`INSERT INTO roster (team_id, player_id, jersey, position, joined_at) SELECT team_id, ?, jersey, position, joined_at FROM roster WHERE player_id = ?
		 ON CONFLICT (team_id, player_id) DO UPDATE SET jersey = COALESCE(roster.jersey, EXCLUDED.jersey), position = COALESCE(roster.position, EXCLUDED.position)`,
		to,
		from
	);
	for (const [table, key] of [
		['rsvps', 'event_id'],
		['attendance', 'event_id'],
		['form_responses', 'form_id']
	] as const)
		await run(`UPDATE ${table} SET player_id = ? WHERE player_id = ? AND NOT EXISTS (SELECT 1 FROM ${table} x WHERE x.${key} = ${table}.${key} AND x.player_id = ?)`, to, from, to);
	// Dues and fees for the imported copy now belong to the real kid (they'd otherwise lose their player).
	await run('UPDATE payments SET player_id = ? WHERE player_id = ?', to, from);
	await run('UPDATE stream_markers SET player_id = ? WHERE player_id = ?', to, from);
	await run('DELETE FROM players WHERE id = ?', from);
}

/** `playerIds`: the family's kids as they are now (an imported kid merged into yours has your kid's id). */
async function markLinked(r: LinkRow, user: SessionUser, householdId: string, playerIds?: string[]) {
	const players = (await kidsIn(householdId)).filter((p) => !playerIds || playerIds.includes(p.id));
	await run(
		"UPDATE family_links SET status = 'linked', linked_user_id = ?, linked_at = ?, household_id = ?, players = ?, updated_at = ? WHERE id = ?",
		user.id,
		now(),
		householdId,
		JSON.stringify(players.map((p) => ({ id: p.id, firstName: p.firstName, lastName: p.lastName }))),
		now(),
		r.id
	);
	await run('DELETE FROM invites WHERE code = ?', r.code);
}

/**
 * Link the family to your account. With no kids of your own yet you simply join the
 * imported household. Otherwise each imported kid is either one of yours (`matches`
 * maps imported id → your kid's id, and the two become one) or new to your family.
 */
export async function acceptLink(user: SessionUser, code: unknown, input: { matches?: unknown } = {}) {
	const r = await linkByCode(code);
	if (r.status === 'linked') {
		if (r.linked_user_id === user.id || (user.householdId && user.householdId === r.household_id)) return { householdId: r.household_id, teamId: r.team_id };
		throw badRequest('Someone already linked this family. If they’re yours, ask them to invite you to the household from Family.');
	}
	if (user.playerId && !isGuardian(user)) throw forbidden('Ask a parent or guardian to link your family');
	const why = blocked(user, r);
	if (why) throw forbidden(why);
	const hid = r.household_id;
	if (!hid) throw notFound('This family is no longer on the team');
	const imported = await kidsIn(hid);
	const mine = user.householdId ? await kidsIn(user.householdId) : [];
	// No answer given (a code typed in under Join with an invite code): match the obvious ones.
	const matches = (input.matches === undefined ? suggest(imported, mine) : input.matches && typeof input.matches === 'object' ? input.matches : {}) as Record<string, unknown>;
	let householdId = hid;
	let finalIds: string[] | undefined;
	await tx(async () => {
		if (!user.householdId || (!mine.length && user.householdId !== hid)) {
			// No kids yet: you join the imported household (and leave your empty one).
			const old = user.householdId;
			await run('UPDATE users SET household_id = ? WHERE id = ?', hid, user.id);
			if (old) await run('DELETE FROM households WHERE id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE household_id = ?) AND NOT EXISTS (SELECT 1 FROM players WHERE household_id = ?)', old, old, old);
		} else if (user.householdId !== hid) {
			householdId = user.householdId;
			const used = new Set<string>();
			finalIds = [];
			let count = mine.length;
			for (const k of imported) {
				const target = typeof matches[k.id] === 'string' ? (matches[k.id] as string) : null;
				if (target && mine.some((m) => m.id === target) && !used.has(target)) {
					used.add(target);
					await mergePlayer(k.id, target);
					finalIds.push(target);
				} else {
					await run('UPDATE players SET household_id = ?, color = ? WHERE id = ?', householdId, KID_COLORS[count++ % KID_COLORS.length], k.id);
					finalIds.push(k.id);
				}
			}
			await run('DELETE FROM invites WHERE household_id = ?', hid);
			await run('UPDATE family_links SET household_id = ? WHERE household_id = ? AND id != ?', householdId, hid, r.id);
			await moveHouseholdRecords(hid, householdId);
			await run('DELETE FROM households WHERE id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE household_id = ?) AND NOT EXISTS (SELECT 1 FROM players WHERE household_id = ?)', hid, hid, hid);
		}
		await markLinked(r, user, householdId, finalIds);
	});
	if (r.created_by && r.created_by !== user.id) {
		const team = await teamName(r.team_id);
		await notify([r.created_by], { kind: 'family_link', title: tl('{0} linked their family', [user.name]), body: tl('{0} is set up on {1}', [names(imported), team]), path: `/teams/${r.team_id}/families` });
	}
	// Now there's a family to pay any organization registration.
	await syncTeamPlayerFees(r.team_id).catch((err) => console.error('[payments]', err));
	return { householdId, teamId: r.team_id };
}

/** “Not my family”: only the person it was sent to can say so. */
export async function declineLink(user: SessionUser, code: unknown) {
	const r = await linkByCode(code);
	if (r.status === 'linked') throw badRequest('This family is already linked');
	if (!r.guardian_email || r.guardian_email !== user.email.toLowerCase()) throw forbidden('Only the person this was sent to can turn it down');
	await run("UPDATE family_links SET status = 'declined', updated_at = ? WHERE id = ?", now(), r.id);
	if (r.created_by) {
		const kids = await kidsIn(r.household_id);
		await notify([r.created_by], { kind: 'family_link', title: tl('{0} says {1} isn’t theirs', [user.name, names(kids)]), body: tl('Check the email address for this family'), path: `/teams/${r.team_id}/families` });
	}
	return { ok: true };
}

/** Families still waiting for someone with this (confirmed) address, for Needs you. */
export async function pendingLinksFor(user: SessionUser) {
	if (!user.emailVerified) return [];
	const rows = await all<LinkRow & { team_name: string }>(
		`SELECT l.*, t.name team_name FROM family_links l JOIN teams t ON t.id = l.team_id
		 WHERE lower(l.guardian_email) = ? AND l.status IN ('unsent','invited') AND l.household_id IS NOT NULL AND l.household_id IS DISTINCT FROM ?`,
		user.email.toLowerCase(),
		user.householdId
	);
	const out: { code: string; teamName: string; kids: string; count: number }[] = [];
	for (const r of rows) {
		const kids = await kidsIn(r.household_id);
		out.push({ code: r.code, teamName: r.team_name, kids: names(kids), count: kids.length });
	}
	return out;
}

/** Is this invite code a family link (rather than a co-guardian invite)? */
export async function isFamilyLinkCode(code: string) {
	return !!(await get('SELECT 1 FROM family_links WHERE code = ?', code.trim().toUpperCase()));
}

/**
 * Signed up from a family link. Nothing is linked until they confirm their email (linkOnVerify),
 * so a mistyped or forwarded link can't hand someone the kids. A link the coach shared by hand
 * (no email on it) is claimed for this address now and links the same way.
 */
export async function claimLinkAtSignup(user: SessionUser, code: string) {
	const r = await get<LinkRow>('SELECT * FROM family_links WHERE code = ?', code.trim().toUpperCase());
	if (!r || r.status === 'linked' || r.guardian_email) return;
	await run("UPDATE family_links SET guardian_email = ?, status = 'invited', updated_at = ? WHERE id = ? AND guardian_email IS NULL", user.email.toLowerCase(), now(), r.id);
}

/**
 * Just confirmed their email. If they have no kids yet, families waiting for this address
 * link themselves (kids with the same name and birthday become one); otherwise they're
 * left for the parent to confirm under Needs you.
 */
export async function linkOnVerify(user: SessionUser) {
	if (!user.emailVerified || (user.playerId && !isGuardian(user))) return 0;
	const mine = user.householdId ? await kidsIn(user.householdId) : [];
	if (mine.length) return 0;
	const rows = await all<LinkRow>(
		"SELECT * FROM family_links WHERE lower(guardian_email) = ? AND status IN ('unsent','invited') AND household_id IS NOT NULL ORDER BY created_at",
		user.email.toLowerCase()
	);
	let linked = 0;
	for (const r of rows) {
		const fresh = (await loadUser(user.id))!;
		const imported = await kidsIn(r.household_id);
		const yours = fresh.householdId && fresh.householdId !== r.household_id ? await kidsIn(fresh.householdId) : [];
		await acceptLink(fresh, r.code, { matches: suggest(imported, yours) });
		linked++;
	}
	return linked;
}

/**
 * Somos Sports staff fix a family invite sent to the wrong address: point it at the right email and
 * send it again (from the coach who made it). A linked family stays linked; move the player instead.
 */
export async function staffResendLink(staff: SessionUser, linkId: string, email: unknown, origin: string) {
	const r = await get<LinkRow>('SELECT * FROM family_links WHERE id = ?', linkId);
	if (!r) throw notFound('Family not found');
	if (r.status === 'linked') throw badRequest('This family is already linked. Move the player to the right family instead.');
	if (email !== undefined) {
		const e = cleanEmail(email);
		if (!e) throw badRequest('Enter a valid email');
		await run("UPDATE family_links SET guardian_email = ?, status = CASE WHEN status = 'declined' THEN 'unsent' ELSE status END, updated_at = ? WHERE id = ?", e, now(), r.id);
	}
	const fresh = (await get<LinkRow>('SELECT * FROM family_links WHERE id = ?', linkId))!;
	const from = (r.created_by ? await loadUser(r.created_by) : null) ?? staff;
	if (!(await deliver(from, fresh, origin))) throw badRequest('This family has no email to send to');
	return fresh.guardian_email;
}
