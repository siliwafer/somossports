import { acceptLink } from './links.ts';
import { all, get, run, now, id, tx, inviteCode, inList } from './db.ts';
import { findUserByEmail, type SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import {
	ageOn,
	canManageRoster,
	canManageSchedule,
	clubRoles,
	isGuardian,
	myPlayerIds,
	requireNotSuspended,
	requireTeamAccess,
	teamAccess,
	visibleTeamIds,
	type ClubRole
} from './policy.ts';
import { postSystemMessage } from './chat.ts';
import { notify } from './notify.ts';
import { tl } from './locale.ts';
import type { Listing, Team, TeamSummary } from '../types.ts';
import { GENDERS, LEVELS, sportId } from '../sports.ts';
import { syncTeamPlayerFees } from './payments.ts';

interface TeamRow {
	id: string;
	public_clips?: number;
	club_id: string | null;
	club_name: string | null;
	name: string;
	sport: string;
	season: string;
	age_group: string | null;
	color: string;
	timezone: string;
	roster_count: number;
	listed: number;
	recruiting: number;
	level: Listing['level'];
	gender: Listing['gender'];
	city: string | null;
	about: string | null;
}

const TEAM_SELECT = `SELECT t.*, c.name club_name, (SELECT COUNT(*) FROM roster r WHERE r.team_id = t.id) roster_count
	FROM teams t LEFT JOIN clubs c ON c.id = t.club_id`;

const TEAM_COLORS = ['#0f766e', '#1d4ed8', '#b91c1c', '#7e22ce', '#c2410c', '#15803d', '#be185d', '#0369a1'];

const clean = (s: string, max = 100) => s.trim().slice(0, max);

function validTimezone(tz: string) {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

async function summary(user: SessionUser, t: TeamRow, mine: string[]): Promise<TeamSummary> {
	const onTeam = mine.length
		? (
				await all<{ player_id: string }>(
					`SELECT player_id FROM roster WHERE team_id = ? AND player_id IN (${inList(mine)})`,
					t.id,
					...mine
				)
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
		access: (await teamAccess(user, t.id))!,
		canManage: await canManageSchedule(user, t.id),
		myPlayerIds: onTeam,
		rosterCount: t.roster_count,
		pendingRequests: (await canManageRoster(user, t.id))
			? Number((await get<{ n: number }>("SELECT COUNT(*) n FROM join_requests WHERE team_id = ? AND status = 'pending'", t.id))!.n)
			: 0
	};
}

export async function listTeams(user: SessionUser): Promise<TeamSummary[]> {
	const ids = await visibleTeamIds(user);
	if (!ids.length) return [];
	const mine = await myPlayerIds(user);
	const rows = await all<TeamRow>(`${TEAM_SELECT} WHERE t.id IN (${inList(ids)}) AND t.archived = 0 ORDER BY t.name`, ...ids);
	return Promise.all(rows.map((t) => summary(user, t, mine)));
}

async function currentInvite(user: SessionUser, teamId: string, kind: 'team_family' | 'team_staff') {
	const inv = await get<{ code: string; expires_at: string | null }>('SELECT code, expires_at FROM invites WHERE team_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1', teamId, kind);
	// A coach code lasts 14 days, so an old one passed around can't make anyone a coach later.
	if (kind === 'team_staff' && (!inv || (inv.expires_at && inv.expires_at < now()))) return createInvite(user, teamId, kind, 'coach');
	return inv?.code ?? null;
}

export async function getTeam(user: SessionUser, teamId: string): Promise<Team> {
	await requireTeamAccess(user, teamId);
	const t = (await get<TeamRow>(`${TEAM_SELECT} WHERE t.id = ?`, teamId))!;
	const manage = await canManageRoster(user, teamId);
	const isStaff = await canManageSchedule(user, teamId);
	const roster = await all<{ player_id: string; first_name: string; last_name: string; jersey: string | null; position: string | null; birthdate: string; household_id: string }>(
		`SELECT p.id player_id, p.first_name, p.last_name, r.jersey, r.position, p.birthdate, p.household_id
		 FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ? ORDER BY p.first_name`,
		teamId
	);
	const households = [...new Set(roster.map((r) => r.household_id))];
	const guardianRows = await all<{ id: string; name: string; household_id: string }>(
		`SELECT id, name, household_id FROM users WHERE household_id IN (${inList(households)}) AND player_id IS NULL ORDER BY name`,
		...households
	);
	return {
		...(await summary(user, t, await myPlayerIds(user))),
		timezone: t.timezone,
		listed: !!t.listed,
		recruiting: !!t.recruiting,
		level: t.level,
		gender: t.gender,
		city: t.city,
		about: t.about,
		publicClips: !!t.public_clips,
		roster: roster.map((r) => ({
			playerId: r.player_id,
			firstName: r.first_name,
			lastName: isStaff ? r.last_name : r.last_name.charAt(0) + '.',
			jersey: r.jersey,
			position: r.position,
			age: isStaff ? ageOn(r.birthdate) : 0,
			guardians: guardianRows.filter((g) => g.household_id === r.household_id).map((g) => ({ id: g.id, name: g.name }))
		})),
		staff: (
			await all<{ user_id: string; name: string; role: 'coach' | 'manager' }>(
				'SELECT s.user_id, u.name, s.role FROM team_staff s JOIN users u ON u.id = s.user_id WHERE s.team_id = ? ORDER BY s.role, u.name',
				teamId
			)
		).map((s) => ({ userId: s.user_id, name: s.name, role: s.role })),
		familyInviteCode: manage ? await currentInvite(user, teamId, 'team_family') : null,
		staffInviteCode: manage ? await currentInvite(user, teamId, 'team_staff') : null,
		staffInviteRole: manage ? ((await get<{ role: string | null }>("SELECT role FROM invites WHERE team_id = ? AND kind = 'team_staff' ORDER BY created_at DESC LIMIT 1", teamId))?.role === 'manager' ? 'manager' : 'coach') : null,
		families: manage ? await familyCounts(teamId) : null
	};
}

/** Imported families on the team, and how many have linked an account. */
async function familyCounts(teamId: string) {
	const r = (await get<{ total: number; linked: number }>("SELECT COUNT(*)::int total, COUNT(*) FILTER (WHERE status = 'linked')::int linked FROM family_links WHERE team_id = ?", teamId))!;
	return r.total ? { total: Number(r.total), linked: Number(r.linked) } : null;
}

async function createInvite(user: SessionUser, teamId: string, kind: 'team_family' | 'team_staff', role: string | null = null) {
	const code = inviteCode();
	await run(
		'INSERT INTO invites (code, kind, team_id, role, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
		code,
		kind,
		teamId,
		role,
		user.id,
		kind === 'team_staff' ? new Date(Date.now() + 14 * 86400_000).toISOString() : null,
		now()
	);
	return code;
}

/** A real IANA zone (America/New_York), or undefined. */
export function validZone(z: unknown): string | undefined {
	if (typeof z !== 'string' || !z || z.length > 64) return undefined;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: z });
		return z;
	} catch {
		return undefined;
	}
}

async function teamZoneOfClub(clubId: string) {
	return (await get<{ timezone: string }>('SELECT timezone FROM teams WHERE club_id = ? ORDER BY created_at LIMIT 1', clubId))?.timezone;
}

/** A team's time zone. */
export async function teamZone(teamId: string | null | undefined) {
	return (teamId && (await get<{ timezone: string }>('SELECT timezone FROM teams WHERE id = ?', teamId))?.timezone) || 'America/Los_Angeles';
}

export async function createTeam(
	user: SessionUser,
	input: { name: string; sport: string; season: string; ageGroup?: string | null; color?: string; timezone?: string; clubId?: string | null; role?: 'coach' | 'manager' } & Partial<Listing>
) {
	requireNotSuspended(user);
	if (!input.name?.trim() || !input.sport?.trim() || !input.season?.trim()) throw badRequest('name, sport and season are required');
	if (input.clubId && !(await clubRoles(user.id, input.clubId)).some((r) => r === 'owner' || r === 'director'))
		throw forbidden('Only club owners and directors can add teams to a club');
	if (user.playerId && !isGuardian(user)) throw forbidden('Players cannot create teams');
	if (input.color !== undefined && !/^#[0-9a-f]{6}$/i.test(input.color)) throw badRequest('color must be #rrggbb');
	if (input.timezone !== undefined && !validTimezone(input.timezone)) throw badRequest('Unknown timezone');
	if (input.role !== undefined && !['coach', 'manager'].includes(input.role)) throw badRequest('role must be coach or manager');
	const teamId = id('team');
	const count = (await get<{ n: number }>('SELECT COUNT(*) n FROM teams'))!.n;
	await tx(async () => {
		await run(
			`INSERT INTO teams (id, club_id, name, sport, season, age_group, color, timezone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			teamId,
			input.clubId ?? null,
			clean(input.name),
			sportId(clean(input.sport, 40)),
			clean(input.season, 40),
			input.ageGroup ? clean(input.ageGroup, 40) : null,
			input.color ?? TEAM_COLORS[count % TEAM_COLORS.length],
			// The creator's own zone (apps and the web send it); a club's other teams'; Pacific last.
			validZone(input.timezone) ?? (input.clubId ? await teamZoneOfClub(input.clubId) : undefined) ?? 'America/Los_Angeles',
			now()
		);
		await run('INSERT INTO team_staff (team_id, user_id, role) VALUES (?, ?, ?)', teamId, user.id, input.role ?? 'coach');
		await applyListing(teamId, input);
		for (const [kind, name] of [
			['team', 'Team chat'],
			['parents', 'Parents'],
			['announcements', 'Announcements']
		])
			await run('INSERT INTO channels (id, team_id, kind, name, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', id('chn'), teamId, kind, name, user.id, now());
		await createInvite(user, teamId, 'team_family');
		await createInvite(user, teamId, 'team_staff', 'coach');
	});
	return getTeam(user, teamId);
}

/** Discover listing fields, validated; only the ones present are changed. */
async function applyListing(teamId: string, input: Partial<Listing>) {
	if (input.level !== undefined && !LEVELS.some((l) => l.id === input.level)) throw badRequest('level must be rec, club, school or adult');
	if (input.gender !== undefined && input.gender !== null && !GENDERS.some((g) => g.id === input.gender)) throw badRequest('gender must be coed, girls or boys');
	if (input.listed !== undefined) await run('UPDATE teams SET listed = ? WHERE id = ?', input.listed ? 1 : 0, teamId);
	if (input.recruiting !== undefined) await run('UPDATE teams SET recruiting = ? WHERE id = ?', input.recruiting ? 1 : 0, teamId);
	if (input.level !== undefined) await run('UPDATE teams SET level = ? WHERE id = ?', input.level, teamId);
	if (input.gender !== undefined) await run('UPDATE teams SET gender = ? WHERE id = ?', input.gender, teamId);
	if (input.city !== undefined) await run('UPDATE teams SET city = ? WHERE id = ?', input.city?.trim() ? clean(input.city, 60) : null, teamId);
	if (input.about !== undefined) await run('UPDATE teams SET about = ? WHERE id = ?', input.about?.trim() ? clean(input.about, 600) : null, teamId);
}

export async function updateTeam(
	user: SessionUser,
	teamId: string,
	input: { name?: string; sport?: string; season?: string; ageGroup?: string | null; color?: string; archived?: boolean; timezone?: string; publicClips?: boolean } & Partial<Listing>
) {
	if (!(await canManageRoster(user, teamId))) throw forbidden();
	if (input.color !== undefined && !/^#[0-9a-f]{6}$/i.test(input.color)) throw badRequest('color must be #rrggbb');
	if (input.sport !== undefined && !String(input.sport).trim()) throw badRequest('sport is required');
	await tx(async () => {
		const cols: Record<string, string> = { name: 'name', season: 'season', ageGroup: 'age_group', color: 'color' };
		for (const [k, col] of Object.entries(cols)) {
			const v = (input as Record<string, string | null | undefined>)[k];
			if (v !== undefined) await run(`UPDATE teams SET ${col} = ? WHERE id = ?`, v === null ? null : clean(v), teamId);
		}
		if (input.sport !== undefined) await run('UPDATE teams SET sport = ? WHERE id = ?', sportId(clean(input.sport, 40)), teamId);
		if (input.archived !== undefined) await run('UPDATE teams SET archived = ? WHERE id = ?', input.archived ? 1 : 0, teamId);
		if (input.publicClips !== undefined) await run('UPDATE teams SET public_clips = ? WHERE id = ?', input.publicClips ? 1 : 0, teamId);
		if (input.timezone !== undefined) {
			const zone = validZone(input.timezone);
			if (!zone) throw badRequest('Choose a time zone from the list');
			await run('UPDATE teams SET timezone = ? WHERE id = ?', zone, teamId);
		}
		await applyListing(teamId, input);
	});
	return getTeam(user, teamId);
}

/** A new family or staff code (the old one stops working). A staff code makes coaches, or team managers. */
export async function rotateInvite(user: SessionUser, teamId: string, kind: 'family' | 'staff', role: 'coach' | 'manager' = 'coach') {
	if (!(await canManageRoster(user, teamId))) throw forbidden();
	const k = kind === 'staff' ? 'team_staff' : 'team_family';
	await run('DELETE FROM invites WHERE team_id = ? AND kind = ?', teamId, k);
	await createInvite(user, teamId, k, kind === 'staff' ? role : null);
	return getTeam(user, teamId);
}

export async function updateRosterEntry(user: SessionUser, teamId: string, playerId: string, input: { jersey?: string | null; position?: string | null }) {
	if (!(await canManageRoster(user, teamId))) throw forbidden();
	if (input.jersey !== undefined)
		await run('UPDATE roster SET jersey = ? WHERE team_id = ? AND player_id = ?', input.jersey ? clean(input.jersey, 10) : null, teamId, playerId);
	if (input.position !== undefined)
		await run('UPDATE roster SET position = ? WHERE team_id = ? AND player_id = ?', input.position ? clean(input.position, 40) : null, teamId, playerId);
	return getTeam(user, teamId);
}

export async function removeFromRoster(user: SessionUser, teamId: string, playerId: string) {
	const isFamily = (await myPlayerIds(user)).includes(playerId) && isGuardian(user);
	if (!(await canManageRoster(user, teamId)) && !isFamily) throw forbidden();
	await run('DELETE FROM roster WHERE team_id = ? AND player_id = ?', teamId, playerId);
	// Off the team: no more shared private details, carpool seats or answers for its coming games.
	await run('DELETE FROM profile_shares WHERE team_id = ? AND player_id = ?', teamId, playerId);
	const future = "SELECT id FROM events WHERE team_id = ? AND starts_at > ?";
	await run(`DELETE FROM ride_passengers WHERE player_id = ? AND ride_id IN (SELECT id FROM rides WHERE event_id IN (${future}))`, playerId, teamId, now());
	await run(`DELETE FROM rsvps WHERE player_id = ? AND event_id IN (${future})`, playerId, teamId, now());
}

export async function removeStaff(user: SessionUser, teamId: string, staffUserId: string) {
	if (!(await canManageRoster(user, teamId))) throw forbidden();
	const remaining = (await get<{ n: number }>('SELECT COUNT(*) n FROM team_staff WHERE team_id = ? AND user_id != ?', teamId, staffUserId))!.n;
	if (remaining === 0) throw badRequest('A team needs at least one coach or manager');
	await run('DELETE FROM team_staff WHERE team_id = ? AND user_id = ?', teamId, staffUserId);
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

export async function findInvite(code: string) {
	const inv = typeof code === 'string' && code.length < 20 ? await get<InviteRow>('SELECT * FROM invites WHERE code = ?', code.trim().toUpperCase()) : undefined;
	if (!inv || (inv.expires_at && inv.expires_at < now())) throw notFound('That invite code is not valid');
	return inv;
}

export async function previewInvite(code: string) {
	const inv = await findInvite(code);
	if (inv.kind === 'household') {
		// A coach's family link: name the team, not the placeholder household.
		const link = await get<{ name: string }>('SELECT t.name FROM family_links l JOIN teams t ON t.id = l.team_id WHERE l.code = ?', inv.code);
		if (link) return { kind: 'family_link', name: link.name };
		const h = (await get<{ name: string }>('SELECT name FROM households WHERE id = ?', inv.household_id!))!;
		return { kind: inv.kind, name: h.name };
	}
	const t = (await get<{ name: string; sport: string; season: string }>('SELECT name, sport, season FROM teams WHERE id = ?', inv.team_id!))!;
	return { kind: inv.kind, name: t.name, sport: t.sport, season: t.season, teamId: inv.team_id };
}

/** A co-guardian invite is used once; the family's other guardians hear who joined. */
export async function guardianJoined(user: SessionUser, code: string, householdId: string) {
	await run("DELETE FROM invites WHERE code = ? AND kind = 'household'", code);
	const others = (await all<{ id: string }>('SELECT id FROM users WHERE household_id = ? AND id != ? AND player_id IS NULL', householdId, user.id)).map((r) => r.id);
	await notify(others, { kind: 'safety', title: tl('{0} joined your family', [user.name]), body: tl('They can see and act for your kids. If you don’t know them, remove them under Family.'), path: '/family' });
}

/**
 * Accept an invite as a signed-in user.
 *  - team_family: add the chosen household players to the roster.
 *  - team_staff: become a coach/manager.
 *  - household: join as a co-guardian (only if you aren't already in one with kids).
 */
export async function acceptInvite(user: SessionUser, code: string, playerIds: string[] = []) {
	const inv = await findInvite(code);
	if (inv.kind !== 'household') requireNotSuspended(user);
	if (inv.kind === 'team_staff') {
		if (user.playerId && !isGuardian(user)) throw forbidden('Players cannot join as staff');
		const res = await run('INSERT INTO team_staff (team_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', inv.team_id!, user.id, inv.role ?? 'coach');
		if (res.changes) await postSystemMessage(inv.team_id!, `${user.name} joined as ${inv.role ?? 'coach'}`);
		return { teamId: inv.team_id };
	}
	if (inv.kind === 'team_family') {
		if (!isGuardian(user)) throw forbidden('Ask a guardian to add you to the team');
		const mine = new Set(await myPlayerIds(user));
		if (!Array.isArray(playerIds) || !playerIds.length) throw badRequest('Choose which players are joining the team');
		const names: string[] = [];
		await tx(async () => {
			for (const pid of playerIds) {
				if (!mine.has(pid)) throw forbidden('You can only add players from your household');
				const res = await run('INSERT INTO roster (team_id, player_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', inv.team_id!, pid, now());
				if (res.changes) names.push((await get<{ first_name: string }>('SELECT first_name FROM players WHERE id = ?', pid))!.first_name);
			}
		});
		if (names.length) {
			await postSystemMessage(inv.team_id!, `${names.join(' & ')} joined the team`);
			await syncTeamPlayerFees(inv.team_id!).catch((err) => console.error('[payments]', err));
		}
		return { teamId: inv.team_id };
	}
	// household
	if (await get('SELECT 1 FROM family_links WHERE code = ?', inv.code)) {
		const linked = await acceptLink(user, inv.code);
		return { householdId: linked.householdId, teamId: linked.teamId };
	}
	if (user.playerId) throw forbidden('Players cannot join another household');
	if (user.householdId === inv.household_id) return { householdId: inv.household_id };
	if (user.householdId) {
		const kids = (await get<{ n: number }>('SELECT COUNT(*) n FROM players WHERE household_id = ?', user.householdId))!.n;
		if (kids > 0) throw badRequest('You already belong to a household with players. Remove them first or ask a guardian to merge households.');
		const others = (await get<{ n: number }>('SELECT COUNT(*) n FROM users WHERE household_id = ? AND id != ?', user.householdId, user.id))!.n;
		const old = user.householdId;
		await run('UPDATE users SET household_id = ? WHERE id = ?', inv.household_id!, user.id);
		if (others === 0) await run('DELETE FROM households WHERE id = ?', old);
	} else {
		await run('UPDATE users SET household_id = ? WHERE id = ?', inv.household_id!, user.id);
	}
	await guardianJoined(user, inv.code, inv.household_id!);
	return { householdId: inv.household_id };
}

// ---------- Clubs ----------

export async function createClub(user: SessionUser, name: string) {
	if (!name?.trim()) throw badRequest('Club name is required');
	if (user.playerId && !isGuardian(user)) throw forbidden();
	const clubId = id('club');
	await tx(async () => {
		await run('INSERT INTO clubs (id, name, created_at) VALUES (?, ?, ?)', clubId, clean(name), now());
		await run("INSERT INTO club_roles (club_id, user_id, role) VALUES (?, ?, 'owner')", clubId, user.id);
	});
	return clubOverview(user, clubId);
}

export async function myClubs(user: SessionUser) {
	return (
		await all<{ id: string; name: string; roles: string }>(
			`SELECT c.id, c.name, string_agg(cr.role, ',') roles FROM clubs c JOIN club_roles cr ON cr.club_id = c.id
			 WHERE cr.user_id = ? GROUP BY c.id, c.name ORDER BY c.name`,
			user.id
		)
	).map((c) => ({ id: c.id, name: c.name, roles: c.roles.split(',') as ClubRole[] }));
}

export async function clubOverview(user: SessionUser, clubId: string) {
	const roles = await clubRoles(user.id, clubId);
	if (!roles.length) throw notFound('Club not found');
	const club = (await get<{ id: string; name: string; rankings_enabled: number }>('SELECT * FROM clubs WHERE id = ?', clubId))!;
	const ts = now();
	const teams = await all<TeamRow & { staff_names: string | null; upcoming: number }>(
		`SELECT t.*, c.name club_name, (SELECT COUNT(*) FROM roster r WHERE r.team_id = t.id) roster_count,
		   (SELECT string_agg(u.name, ', ') FROM team_staff s JOIN users u ON u.id = s.user_id WHERE s.team_id = t.id) staff_names,
		   (SELECT COUNT(*) FROM events e WHERE e.team_id = t.id AND e.starts_at >= ? AND e.status = 'scheduled') upcoming
		 FROM teams t LEFT JOIN clubs c ON c.id = t.club_id
		 WHERE t.club_id = ? AND t.archived = 0 ORDER BY t.name`,
		ts,
		clubId
	);
	const totals = (await get<{ players: number; coaches: number; events: number }>(
		`SELECT (SELECT COUNT(DISTINCT r.player_id) FROM roster r JOIN teams t ON t.id = r.team_id WHERE t.club_id = ?) players,
		        (SELECT COUNT(DISTINCT s.user_id) FROM team_staff s JOIN teams t ON t.id = s.team_id WHERE t.club_id = ?) coaches,
		        (SELECT COUNT(*) FROM events e JOIN teams t ON t.id = e.team_id WHERE t.club_id = ? AND e.starts_at >= ? AND e.status = 'scheduled') events`,
		clubId,
		clubId,
		clubId,
		ts
	))!;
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
		staff: (
			await all<{ user_id: string; name: string; email: string; role: string }>(
				`SELECT cr.user_id, u.name, u.email, cr.role FROM club_roles cr JOIN users u ON u.id = cr.user_id WHERE cr.club_id = ? ORDER BY cr.role`,
				clubId
			)
		).map((s) => ({ userId: s.user_id, name: s.name, email: s.email, role: s.role }))
	};
}

/** The owner takes a role away (a club always keeps at least one owner). */
export async function removeClubRole(user: SessionUser, clubId: string, userId: string, role: unknown) {
	if (!(await clubRoles(user.id, clubId)).includes('owner')) throw forbidden('Only the club owner can change club roles');
	if (typeof role !== 'string') throw badRequest('Unknown role');
	if (role === 'owner' && Number((await get<{ n: number }>("SELECT COUNT(*) n FROM club_roles WHERE club_id = ? AND role = 'owner' AND user_id != ?", clubId, userId))!.n) === 0)
		throw badRequest('A club needs at least one owner. Make someone else an owner first.');
	await run('DELETE FROM club_roles WHERE club_id = ? AND user_id = ? AND role = ?', clubId, userId, role);
	return clubOverview(user, clubId);
}

export async function addClubRole(user: SessionUser, clubId: string, email: string, role: ClubRole) {
	if (!(await clubRoles(user.id, clubId)).includes('owner')) throw forbidden('Only the club owner can assign club roles');
	if (!['owner', 'director', 'registrar', 'treasurer', 'scheduler'].includes(role)) throw badRequest('Unknown role');
	const target = typeof email === 'string' ? await findUserByEmail(email) : undefined;
	if (!target) throw notFound('No account with that email. Ask them to sign up first.');
	if (target.player_id) throw badRequest('Players cannot hold club roles');
	await run('INSERT INTO club_roles (club_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', clubId, target.id, role);
	return clubOverview(user, clubId);
}
