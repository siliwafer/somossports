/**
 * Organizations (a rec center, a league office, a school) run leagues. A league
 * has divisions by age and gender; coaches register their teams into a
 * division; the organization accepts them, makes a single-elimination bracket
 * or a round-robin schedule, assigns refs and records scores. Each game shows
 * up on both teams' schedules as an ordinary event linked to the match.
 */
import { tl, t } from './locale.ts';
import { all, get, run, now, id, tx, inList } from './db.ts';
import { findUserByEmail, type SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { requireNotSuspended, teamStaffRole } from './policy.ts';
import { notify, teamAudience } from './notify.ts';
import { insertEvent, subAudience, whenText } from './events.ts';
import { sportId } from '../sports.ts';
import { teamZone, validZone } from './teams.ts';
import { chargeRegistration, dropRegistration, grossUp, feePercentFor, orgPlayerFee, syncTeamPlayerFees } from './payments.ts';
import { eligibility } from './forms.ts';
import { standings } from './scores.ts';
import { canScan, canTicket, venueSummaries } from './venues.ts';
import type { Division, DivisionFormat, DivisionGender, DivisionTeam, League, Match, OrgDetail, OrgRole, OrgSummary } from '../types.ts';

const clean = (s: unknown, max = 100) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
const KINDS = ['rec_center', 'league', 'school', 'club'] as const;
const GENDERS: DivisionGender[] = ['coed', 'girls', 'boys', 'women', 'men', 'open'];
const FORMATS: DivisionFormat[] = ['single_elim', 'round_robin'];
const STAFF_ROLES: OrgRole[] = ['admin', 'scheduler', 'ref_coordinator', 'ticketing', 'scanner'];

export async function orgRoles(userId: string, orgId: string): Promise<OrgRole[]> {
	return (await all<{ role: OrgRole }>('SELECT role FROM org_roles WHERE org_id = ? AND user_id = ?', orgId, userId)).map((r) => r.role);
}

/** Admins and schedulers run leagues; ref coordinators handle refs. */
export async function requireOrg(user: SessionUser, orgId: string, roles: OrgRole[] = ['admin', 'scheduler']) {
	const mine = await orgRoles(user.id, orgId);
	if (!mine.some((r) => roles.includes(r))) throw forbidden('Only organization staff can do that');
	return mine;
}

async function leagueRow(leagueId: string) {
	const l = await get<{ id: string; org_id: string; name: string; sport: string; season: string; registration_open: number }>('SELECT * FROM leagues WHERE id = ?', leagueId);
	if (!l) throw notFound('League not found');
	return l;
}

export async function divisionRow(divisionId: string) {
	const d = await get<{ id: string; league_id: string; name: string; age_group: string | null; gender: DivisionGender; format: DivisionFormat; max_teams: number | null; org_id: string; sport: string; league_name: string; fee_cents: number | null; born_after: string | null; born_before: string | null }>(
		`SELECT d.*, l.org_id, l.sport, l.name league_name FROM divisions d JOIN leagues l ON l.id = d.league_id WHERE d.id = ?`,
		divisionId
	);
	if (!d) throw notFound('Division not found');
	return d;
}

export async function orgAdmins(orgId: string) {
	return (await all<{ user_id: string }>("SELECT DISTINCT user_id FROM org_roles WHERE org_id = ? AND role IN ('admin','scheduler')", orgId)).map((r) => r.user_id);
}

// ---------- Organizations ----------

export async function createOrg(user: SessionUser, input: { name?: unknown; kind?: unknown; city?: unknown; about?: unknown }) {
	const name = clean(input.name);
	if (!name) throw badRequest('Organization name is required');
	if (user.playerId && !user.householdId) throw forbidden();
	const kind = KINDS.includes(input.kind as never) ? (input.kind as (typeof KINDS)[number]) : 'rec_center';
	const orgId = id('org');
	await tx(async () => {
		await run('INSERT INTO organizations (id, name, kind, city, about, created_at) VALUES (?, ?, ?, ?, ?, ?)', orgId, name, kind, clean(input.city, 60) || null, clean(input.about, 600) || null, now());
		await run("INSERT INTO org_roles (org_id, user_id, role) VALUES (?, ?, 'admin')", orgId, user.id);
		await run("INSERT INTO channels (id, kind, name, org_id, created_by, created_at) VALUES (?, 'org', 'Coaches', ?, ?, ?)", id('chn'), orgId, user.id, now());
	});
	return orgDetail(user, orgId);
}

/** Organizations you help run, plus ones your teams play in. */
export async function myOrgs(user: SessionUser): Promise<OrgSummary[]> {
	const rows = await all<{ id: string; name: string; kind: OrgSummary['kind']; city: string | null; about: string | null }>(
		`SELECT DISTINCT o.id, o.name, o.kind, o.city, o.about FROM organizations o
		 WHERE o.id IN (SELECT org_id FROM org_roles WHERE user_id = ?)
		    OR o.id IN (SELECT l.org_id FROM leagues l JOIN divisions d ON d.league_id = l.id JOIN division_teams dt ON dt.division_id = d.id
		                JOIN team_staff s ON s.team_id = dt.team_id WHERE s.user_id = ?)
		 ORDER BY o.name`,
		user.id,
		user.id
	);
	return Promise.all(rows.map((o) => summary(user, o)));
}

async function summary(user: SessionUser, o: { id: string; name: string; kind: OrgSummary['kind']; city: string | null; about: string | null }): Promise<OrgSummary> {
	return {
		id: o.id,
		name: o.name,
		kind: o.kind,
		city: o.city,
		about: o.about,
		roles: await orgRoles(user.id, o.id),
		leagueCount: Number((await get<{ n: number }>('SELECT COUNT(*) n FROM leagues WHERE org_id = ?', o.id))!.n)
	};
}

/** Leagues taking registrations, for coaches looking for somewhere to play. */
export async function openLeagues(user: SessionUser, query: { sport?: string | null; q?: string | null } = {}): Promise<League[]> {
	const where = ['l.registration_open = 1'];
	const args: string[] = [];
	if (query.sport) (where.push('l.sport = ?'), args.push(query.sport));
	if (query.q?.trim()) {
		const like = `%${query.q.trim().slice(0, 60)}%`;
		where.push('(l.name ILIKE ? OR o.name ILIKE ? OR o.city ILIKE ?)');
		args.push(like, like, like);
	}
	const rows = await all<{ id: string }>(`SELECT l.id FROM leagues l JOIN organizations o ON o.id = l.org_id WHERE ${where.join(' AND ')} ORDER BY l.season, l.name LIMIT 50`, ...args);
	return Promise.all(rows.map((r) => league(user, r.id)));
}

export async function orgDetail(user: SessionUser, orgId: string): Promise<OrgDetail> {
	const o = await get<{ id: string; name: string; kind: OrgSummary['kind']; city: string | null; about: string | null; slug: string | null; public: number }>('SELECT * FROM organizations WHERE id = ?', orgId);
	if (!o) throw notFound('Organization not found');
	const roles = await orgRoles(user.id, orgId);
	const leagues = await all<{ id: string }>('SELECT id FROM leagues WHERE org_id = ? ORDER BY created_at', orgId);
	return {
		...(await summary(user, o)),
		canManage: roles.some((r) => r === 'admin' || r === 'scheduler'),
		isAdmin: roles.includes('admin'),
		slug: o.slug,
		public: !!o.public,
		leagues: await Promise.all(leagues.map((l) => league(user, l.id))),
		staff: (await all<{ user_id: string; name: string; role: OrgRole }>(
			'SELECT r.user_id, u.name, r.role FROM org_roles r JOIN users u ON u.id = r.user_id WHERE r.org_id = ? ORDER BY r.role, u.name',
			orgId
		)).map((s) => ({ userId: s.user_id, name: s.name, role: s.role })),
		canTicket: canTicket(roles),
		canScan: canScan(roles),
		venues: roles.length ? await venueSummaries(orgId) : [],
		playerFee: await orgPlayerFee(user, orgId)
	};
}

export async function addOrgRole(user: SessionUser, orgId: string, email: unknown, role: unknown) {
	await requireOrg(user, orgId, ['admin']);
	if (!STAFF_ROLES.includes(role as OrgRole)) throw badRequest('role must be admin, scheduler, ref_coordinator, ticketing or scanner');
	const target = typeof email === 'string' ? await findUserByEmail(email) : undefined;
	if (!target) throw notFound('No account with that email. Ask them to sign up first.');
	if (target.player_id) throw badRequest('Players cannot run organizations');
	await run('INSERT INTO org_roles (org_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', orgId, target.id, role as string);
	return orgDetail(user, orgId);
}

/** Take a role away from someone on the org's staff. The last admin can't be removed. */
export async function removeOrgRole(user: SessionUser, orgId: string, userId: string, role: unknown) {
	await requireOrg(user, orgId, ['admin']);
	if (!STAFF_ROLES.includes(role as OrgRole)) throw badRequest('role must be admin, scheduler, ref_coordinator, ticketing or scanner');
	if (role === 'admin') {
		const admins = await all<{ user_id: string }>("SELECT user_id FROM org_roles WHERE org_id = ? AND role = 'admin'", orgId);
		if (admins.length <= 1 && admins[0]?.user_id === userId) throw badRequest('Add another admin first: an organization needs at least one');
	}
	await run('DELETE FROM org_roles WHERE org_id = ? AND user_id = ? AND role = ?', orgId, userId, role as string);
	return orgDetail(user, orgId);
}

// ---------- Leagues and divisions ----------

export async function createLeague(user: SessionUser, orgId: string, input: { name?: unknown; sport?: unknown; season?: unknown }) {
	await requireOrg(user, orgId);
	const name = clean(input.name);
	const season = clean(input.season, 40);
	const sport = sportId(clean(input.sport, 40));
	if (!name || !season || !sport) throw badRequest('name, sport and season are required');
	const leagueId = id('lea');
	await run('INSERT INTO leagues (id, org_id, name, sport, season, created_at) VALUES (?, ?, ?, ?, ?, ?)', leagueId, orgId, name, sport, season, now());
	return league(user, leagueId);
}

export async function updateLeague(user: SessionUser, leagueId: string, input: { registrationOpen?: unknown; name?: unknown }) {
	const l = await leagueRow(leagueId);
	await requireOrg(user, l.org_id);
	if (typeof input.registrationOpen === 'boolean') await run('UPDATE leagues SET registration_open = ? WHERE id = ?', input.registrationOpen ? 1 : 0, leagueId);
	if (clean(input.name)) await run('UPDATE leagues SET name = ? WHERE id = ?', clean(input.name), leagueId);
	return league(user, leagueId);
}

export async function createDivision(user: SessionUser, leagueId: string, input: { name?: unknown; ageGroup?: unknown; gender?: unknown; format?: unknown; maxTeams?: unknown }) {
	const l = await leagueRow(leagueId);
	await requireOrg(user, l.org_id);
	const name = clean(input.name);
	if (!name) throw badRequest('Division name is required');
	const gender = GENDERS.includes(input.gender as DivisionGender) ? (input.gender as DivisionGender) : 'coed';
	const format = FORMATS.includes(input.format as DivisionFormat) ? (input.format as DivisionFormat) : 'single_elim';
	const max = Number(input.maxTeams);
	await run(
		'INSERT INTO divisions (id, league_id, name, age_group, gender, format, max_teams, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
		id('div'),
		leagueId,
		name,
		clean(input.ageGroup, 40) || null,
		gender,
		format,
		Number.isInteger(max) && max > 1 ? max : null,
		now()
	);
	return league(user, leagueId);
}

export async function league(user: SessionUser, leagueId: string): Promise<League> {
	const l = await leagueRow(leagueId);
	const org = (await get<{ name: string }>('SELECT name FROM organizations WHERE id = ?', l.org_id))!;
	const roles = await orgRoles(user.id, l.org_id);
	const divs = await all<{ id: string }>('SELECT id FROM divisions WHERE league_id = ? ORDER BY created_at', leagueId);
	return {
		id: l.id,
		orgId: l.org_id,
		orgName: org.name,
		name: l.name,
		sport: l.sport,
		season: l.season,
		registrationOpen: !!l.registration_open,
		canManage: roles.some((r) => r === 'admin' || r === 'scheduler'),
		divisions: await Promise.all(divs.map((d) => division(user, d.id))),
		forms: roles.includes('admin')
			? (await (await import('./forms.ts')).leagueForms(user, l.id)).map((f) => ({ id: f.id, kind: f.kind, title: f.title, done: f.done, total: f.total }))
			: undefined
	};
}

const roundName = (round: number, rounds: number, format: DivisionFormat) => {
	if (format === 'round_robin') return t('Week {0}', [round]);
	const fromEnd = rounds - round;
	return fromEnd === 0 ? t('Final') : fromEnd === 1 ? t('Semifinal') : fromEnd === 2 ? t('Quarterfinal') : t('Round {0}', [round]);
};

export async function division(user: SessionUser, divisionId: string): Promise<Division> {
	const d = await divisionRow(divisionId);
	const teams = await all<{ team_id: string; name: string; color: string; status: DivisionTeam['status']; seed: number | null }>(
		`SELECT dt.team_id, t.name, t.color, dt.status, dt.seed FROM division_teams dt JOIN teams t ON t.id = dt.team_id
		 WHERE dt.division_id = ? ORDER BY dt.status, dt.seed NULLS LAST, t.name`,
		divisionId
	);
	const matchRows = await all<{
		id: string; round: number; slot: number; home_team_id: string | null; away_team_id: string | null; starts_at: string | null; ends_at: string | null;
		location_name: string | null; address: string | null; home_score: number | null; away_score: number | null; winner_team_id: string | null; status: Match['status'];
	}>('SELECT * FROM matches WHERE division_id = ? ORDER BY round, slot', divisionId);
	const names = new Map(teams.map((t) => [t.team_id, t]));
	const rounds = Math.max(0, ...matchRows.map((m) => m.round));
	const ids = matchRows.map((m) => m.id);
	const refs = ids.length
		? await all<{ id: string; match_id: string; user_id: string; name: string; role: string; status: string }>(
				`SELECT a.id, a.match_id, a.ref_user_id user_id, u.name, a.role, a.status FROM ref_assignments a JOIN users u ON u.id = a.ref_user_id
				 WHERE a.match_id IN (${inList(ids)}) AND a.status IN ('requested','accepted','assigned')`,
				...ids
			)
		: [];
	const record = new Map<string, { w: number; l: number; t: number }>();
	for (const m of matchRows) {
		if (m.status !== 'final' || !m.home_team_id || !m.away_team_id) continue;
		for (const side of [m.home_team_id, m.away_team_id]) if (!record.has(side)) record.set(side, { w: 0, l: 0, t: 0 });
		if (m.home_score === m.away_score) (record.get(m.home_team_id)!.t++, record.get(m.away_team_id)!.t++);
		else {
			record.get(m.winner_team_id!)!.w++;
			record.get(m.winner_team_id === m.home_team_id ? m.away_team_id : m.home_team_id)!.l++;
		}
	}
	const side = (teamId: string | null, score: number | null) => ({
		teamId,
		name: teamId ? (names.get(teamId)?.name ?? null) : null,
		color: teamId ? (names.get(teamId)?.color ?? null) : null,
		score
	});
	return {
		id: d.id,
		leagueId: d.league_id,
		name: d.name,
		ageGroup: d.age_group,
		gender: d.gender,
		format: d.format,
		maxTeams: d.max_teams,
		scheduled: matchRows.length > 0,
		teams: await Promise.all(teams.map(async (t) => ({
			teamId: t.team_id,
			name: t.name,
			color: t.color,
			status: t.status,
			seed: t.seed,
			wins: record.get(t.team_id)?.w ?? 0,
			losses: record.get(t.team_id)?.l ?? 0,
			ties: record.get(t.team_id)?.t ?? 0,
			mine: !!(await teamStaffRole(user.id, t.team_id)),
			ineligible: d.born_after || d.born_before ? (await eligibility(d.id, t.team_id)).ineligible.length : 0,
			fee:
				(await get<{ status: 'due' | 'paid' | 'waived' }>(
					"SELECT p.status FROM payments p JOIN charges c ON c.id = p.charge_id WHERE c.division_id = ? AND c.kind = 'registration' AND p.payer_team_id = ?",
					d.id,
					t.team_id
				))?.status ?? null
		}))),
		// The organization sees its price; coaches entering a team see what they'd be charged.
		feeCents:
			d.fee_cents === null
				? null
				: (await orgRoles(user.id, d.org_id)).length
					? Number(d.fee_cents)
					: grossUp(Number(d.fee_cents), await feePercentFor({ org_id: d.org_id })).charged,
		bornAfter: d.born_after,
		bornBefore: d.born_before,
		standings: d.format === 'round_robin' ? await standings(d.id) : [],
		freeAgents: Number((await get<{ n: number }>("SELECT COUNT(*)::int n FROM free_agents WHERE division_id = ? AND status = 'waiting'", d.id))!.n),
		matches: matchRows.map((m) => ({
			id: m.id,
			divisionId: d.id,
			round: m.round,
			slot: m.slot,
			roundName: roundName(m.round, rounds, d.format),
			home: side(m.home_team_id, m.home_score),
			away: side(m.away_team_id, m.away_score),
			startsAt: m.starts_at,
			endsAt: m.ends_at,
			locationName: m.location_name,
			address: m.address,
			status: m.status,
			winnerTeamId: m.winner_team_id,
			refs: refs.filter((r) => r.match_id === m.id).map((r) => ({ id: r.id, userId: r.user_id, name: r.name, role: r.role, status: r.status }))
		}))
	};
}

// ---------- Registration ----------

/** A coach enters their team into a division; the organization accepts it. */
export async function registerTeam(user: SessionUser, divisionId: string, teamId: unknown) {
	requireNotSuspended(user);
	if (typeof teamId !== 'string' || !(await teamStaffRole(user.id, teamId))) throw forbidden('Only the team’s coach or manager can register it');
	const d = await divisionRow(divisionId);
	const l = await leagueRow(d.league_id);
	if (!l.registration_open) throw badRequest('Registration for this league is closed');
	if (await get('SELECT 1 FROM matches WHERE division_id = ?', divisionId)) throw badRequest('This division has already been scheduled');
	const team = (await get<{ name: string; sport: string }>('SELECT name, sport FROM teams WHERE id = ?', teamId))!;
	if (team.sport !== l.sport) throw badRequest(`This is a ${l.sport} league`);
	if (d.max_teams) {
		const n = Number((await get<{ n: number }>("SELECT COUNT(*) n FROM division_teams WHERE division_id = ? AND status = 'accepted'", divisionId))!.n);
		if (n >= d.max_teams) throw badRequest('This division is full');
	}
	const inel = await eligibility(divisionId, teamId);
	if (inel.ineligible.length)
		throw badRequest(`${inel.ineligible.map((p) => p.name.split(' ')[0]).join(', ')} ${inel.ineligible.length === 1 ? 'is' : 'are'} outside this division’s age range`);
	await run(
		"INSERT INTO division_teams (division_id, team_id, status, registered_by, created_at) VALUES (?, ?, 'pending', ?, ?) ON CONFLICT (division_id, team_id) DO UPDATE SET status = 'pending'",
		divisionId,
		teamId,
		user.id,
		now()
	);
	await notify(await orgAdmins(d.org_id), { kind: 'league', title: tl("{0}: new team", [d.league_name]), body: tl("{0} wants to join {1}.", [team.name, d.name]) });
	return division(user, divisionId);
}

export async function withdrawTeam(user: SessionUser, divisionId: string, teamId: string) {
	const d = await divisionRow(divisionId);
	const isOrg = (await orgRoles(user.id, d.org_id)).some((r) => r === 'admin' || r === 'scheduler');
	if (!isOrg && !(await teamStaffRole(user.id, teamId))) throw forbidden();
	if (await get('SELECT 1 FROM matches WHERE division_id = ?', divisionId)) throw badRequest('This division has already been scheduled');
	await run('DELETE FROM division_teams WHERE division_id = ? AND team_id = ?', divisionId, teamId);
	await leftDivision(d, teamId);
	return division(user, divisionId);
}

/** A team is out of a division: its unpaid fee goes, and the league hears about any paid one to refund. */
async function leftDivision(d: { id: string; name: string; league_name: string; org_id: string }, teamId: string) {
	const paid = await dropRegistration(d.id, teamId);
	if (!paid) return;
	const team = await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId);
	await notify(await orgAdmins(d.org_id), { kind: 'payment', title: tl('{0}: refund a registration fee', [d.league_name]), body: tl('{0} paid for {1} and is no longer in it. Refund them from the division’s fees.', [team?.name ?? '', d.name]), path: `/orgs/${d.org_id}` });
}

export async function decideRegistration(user: SessionUser, divisionId: string, teamId: string, action: unknown) {
	if (action !== 'accept' && action !== 'decline') throw badRequest('action must be accept or decline');
	const d = await divisionRow(divisionId);
	await requireOrg(user, d.org_id);
	if (action === 'accept') {
		const cur = await get<{ status: string }>('SELECT status FROM division_teams WHERE division_id = ? AND team_id = ?', divisionId, teamId);
		if (cur?.status !== 'accepted') {
			if (await get('SELECT 1 FROM matches WHERE division_id = ?', divisionId)) throw badRequest('This division has already been scheduled');
			if (d.max_teams) {
				const n = Number((await get<{ n: number }>("SELECT COUNT(*)::int n FROM division_teams WHERE division_id = ? AND status = 'accepted'", divisionId))!.n);
				if (n >= d.max_teams) throw badRequest('This division is full');
			}
		}
	}
	const res = await run('UPDATE division_teams SET status = ? WHERE division_id = ? AND team_id = ?', action === 'accept' ? 'accepted' : 'declined', divisionId, teamId);
	if (!res.changes) throw notFound('That team has not registered');
	if (action === 'accept') {
		await chargeRegistration(divisionId, teamId);
		await syncTeamPlayerFees(teamId);
	} else await leftDivision(d, teamId);
	const staff = (await all<{ user_id: string }>('SELECT user_id FROM team_staff WHERE team_id = ?', teamId)).map((s) => s.user_id);
	await notify(staff, { kind: 'league', title: d.league_name, body: action === 'accept' ? tl("You're in {0}. The schedule follows once the division is set.", [d.name]) : tl("{0} couldn't take your team.", [d.name]) });
	return division(user, divisionId);
}

// ---------- Scheduling ----------

interface ScheduleInput {
	firstGameAt?: unknown;
	gameMinutes?: unknown;
	daysBetweenRounds?: unknown;
	locationName?: unknown;
	address?: unknown;
	/** The IANA zone the first game time was picked in. */
	timeZone?: unknown;
}

/** How far ahead of UTC a zone's clock is at an instant, in ms. */
function zoneOffset(zone: string, at: number) {
	const p = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
			.formatToParts(new Date(at))
			.map((x) => [x.type, x.value])
	);
	return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000;
}

/**
 * Make the division's games. Single elimination: a seeded bracket padded to a
 * power of two with byes; winners advance. Round robin: everyone plays
 * everyone once (circle method). Games in a round are back to back at one venue.
 */
export async function scheduleDivision(user: SessionUser, divisionId: string, input: ScheduleInput) {
	const d = await divisionRow(divisionId);
	await requireOrg(user, d.org_id);
	if (await get('SELECT 1 FROM matches WHERE division_id = ?', divisionId)) throw badRequest('This division already has a schedule');
	const first = typeof input.firstGameAt === 'string' ? Date.parse(input.firstGameAt) : NaN;
	if (Number.isNaN(first)) throw badRequest('firstGameAt must be a date and time');
	const gameMs = Math.min(Math.max(Number(input.gameMinutes) || 60, 15), 600) * 60_000;
	const dayGap = Math.min(Math.max(Number(input.daysBetweenRounds) || 7, 0), 60);
	const where = { locationName: clean(input.locationName) || null, address: clean(input.address, 200) || null };
	const teams = await all<{ team_id: string; seed: number | null }>(
		"SELECT team_id, seed FROM division_teams WHERE division_id = ? AND status = 'accepted' ORDER BY seed NULLS LAST, created_at",
		divisionId
	);
	if (teams.length < 2) throw badRequest('Accept at least two teams first');
	const ids = teams.map((t) => t.team_id);
	await tx(async () => {
		for (const [i, t] of ids.entries()) await run('UPDATE division_teams SET seed = ? WHERE division_id = ? AND team_id = ?', i + 1, divisionId, t);
		// Rounds land on the same local clock time, across daylight-saving changes, in the teams' zone.
		const zone = validZone(input.timeZone) ?? (await teamZone(ids[0]));
		const at = (round: number, slot: number) => {
			const day = first + (round - 1) * dayGap * 86_400_000;
			const start = day + (zoneOffset(zone, first) - zoneOffset(zone, day)) + slot * (gameMs + 15 * 60_000);
			return { startsAt: new Date(start).toISOString(), endsAt: new Date(start + gameMs).toISOString() };
		};
		const insert = async (round: number, slot: number, home: string | null, away: string | null) => {
			const mid = id('mat');
			const { startsAt, endsAt } = at(round, slot);
			await run(
				`INSERT INTO matches (id, division_id, round, slot, home_team_id, away_team_id, starts_at, ends_at, location_name, address, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				mid, divisionId, round, slot, home, away, startsAt, endsAt, where.locationName, where.address, now()
			);
			return mid;
		};
		if (d.format === 'round_robin') {
			const list: (string | null)[] = ids.length % 2 ? [...ids, null] : [...ids];
			const n = list.length;
			for (let round = 1; round < n; round++) {
				let slot = 0;
				for (let i = 0; i < n / 2; i++) {
					const a = list[i];
					const b = list[n - 1 - i];
					if (a && b) await insert(round, slot++, round % 2 ? a : b, round % 2 ? b : a);
				}
				list.splice(1, 0, list.pop()!); // rotate everyone but the first
			}
		} else {
			// Standard seeding order for a bracket of `size`: 1 v size, 2 v size-1, … arranged so top seeds meet last.
			let size = 2;
			while (size < ids.length) size *= 2;
			let order = [1, 2];
			while (order.length < size) order = order.flatMap((s) => [s, order.length * 2 + 1 - s]);
			const bySeed = (s: number) => ids[s - 1] ?? null;
			const rounds = Math.log2(size);
			// Build later rounds first so earlier matches can point at them.
			const next: string[][] = [];
			for (let r = rounds; r >= 2; r--) {
				const count = size / 2 ** r;
				next[r] = [];
				for (let slot = 0; slot < count; slot++) next[r][slot] = await insert(r, slot, null, null);
			}
			for (let r = rounds; r >= 3; r--)
				for (let slot = 0; slot < next[r - 1].length; slot++)
					await run('UPDATE matches SET next_match_id = ?, next_side = ? WHERE id = ?', next[r][Math.floor(slot / 2)], slot % 2 ? 'away' : 'home', next[r - 1][slot]);
			for (let slot = 0; slot < size / 2; slot++) {
				const home = bySeed(order[slot * 2]);
				const away = bySeed(order[slot * 2 + 1]);
				const mid = await insert(1, slot, home, away);
				if (rounds >= 2) await run('UPDATE matches SET next_match_id = ?, next_side = ? WHERE id = ?', next[2][Math.floor(slot / 2)], slot % 2 ? 'away' : 'home', mid);
				// A bye: the seeded team goes straight through.
				if (!home || !away) await finish(mid, home ?? away, null, null);
			}
		}
	});
	for (const m of await all<{ id: string }>('SELECT id FROM matches WHERE division_id = ? AND home_team_id IS NOT NULL AND away_team_id IS NOT NULL AND status = \'scheduled\'', divisionId))
		await putOnSchedules(m.id, user.id);
	return division(user, divisionId);
}

/** Once both sides of a match are known, add it to each team's schedule. */
export async function putOnSchedules(matchId: string, byUserId: string | null) {
	const m = await get<{ id: string; home_team_id: string; away_team_id: string; starts_at: string; ends_at: string; location_name: string | null; address: string | null; division_id: string }>(
		'SELECT * FROM matches WHERE id = ?',
		matchId
	);
	if (!m?.home_team_id || !m.away_team_id || !m.starts_at) return;
	const d = await divisionRow(m.division_id);
	const names = new Map((await all<{ id: string; name: string }>('SELECT id, name FROM teams WHERE id IN (?, ?)', m.home_team_id, m.away_team_id)).map((t) => [t.id, t.name]));
	// A corrected bracket result can change who plays: the team no longer in it loses the game
	// (and hears so), and the one now in it gets it.
	for (const gone of await all<{ id: string; team_id: string }>('SELECT id, team_id FROM events WHERE match_id = ? AND team_id NOT IN (?, ?)', matchId, m.home_team_id, m.away_team_id)) {
		await run('DELETE FROM events WHERE id = ?', gone.id);
		await notify(await teamAudience(gone.team_id), { kind: 'league', title: tl('{0}: result corrected', [d.name]), body: tl('Your next-round game came off the schedule after a score was corrected.') });
	}
	const have = new Set((await all<{ team_id: string }>('SELECT team_id FROM events WHERE match_id = ?', matchId)).map((e) => e.team_id));
	for (const [teamId, other, homeAway] of [
		[m.home_team_id, m.away_team_id, 'home'],
		[m.away_team_id, m.home_team_id, 'away']
	] as const) {
		if (have.has(teamId)) {
			await run('UPDATE events SET opponent = ?, home_away = ? WHERE match_id = ? AND team_id = ?', names.get(other) ?? 'TBD', homeAway, matchId, teamId);
			continue;
		}
		await insertEvent(
			teamId,
			{
				type: 'game',
				opponent: names.get(other) ?? 'TBD',
				homeAway,
				startsAt: m.starts_at,
				endsAt: m.ends_at,
				arriveAt: new Date(Date.parse(m.starts_at) - 30 * 60_000).toISOString(),
				locationName: m.location_name,
				address: m.address,
				notes: `${d.league_name} · ${d.name}`
			},
			byUserId,
			{ matchId }
		);
	}
}

/** Record a result, move the winner on, and put their next game on the schedule. */
export async function finish(matchId: string, winner: string | null, homeScore: number | null, awayScore: number | null) {
	await run("UPDATE matches SET status = 'final', winner_team_id = ?, home_score = ?, away_score = ? WHERE id = ?", winner, homeScore, awayScore, matchId);
	const m = (await get<{ next_match_id: string | null; next_side: 'home' | 'away' | null }>('SELECT next_match_id, next_side FROM matches WHERE id = ?', matchId))!;
	if (m.next_match_id && winner) {
		await run(`UPDATE matches SET ${m.next_side === 'away' ? 'away_team_id' : 'home_team_id'} = ? WHERE id = ?`, winner, m.next_match_id);
		const next = (await get<{ home_team_id: string | null; away_team_id: string | null }>('SELECT home_team_id, away_team_id FROM matches WHERE id = ?', m.next_match_id))!;
		// The other side of the next match had a bye: winner of this one still plays.
		if (next.home_team_id && next.away_team_id) return m.next_match_id;
	}
	return null;
}

export async function recordScore(user: SessionUser, matchId: string, input: { homeScore?: unknown; awayScore?: unknown }) {
	const m = await get<{ division_id: string; home_team_id: string | null; away_team_id: string | null; status: string; next_match_id: string | null }>('SELECT * FROM matches WHERE id = ?', matchId);
	if (!m) throw notFound('Game not found');
	const d = await divisionRow(m.division_id);
	await requireOrg(user, d.org_id);
	if (!m.home_team_id || !m.away_team_id) throw badRequest('Both teams need to be set first');
	const home = Number(input.homeScore);
	const away = Number(input.awayScore);
	if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0) throw badRequest('Scores must be whole numbers');
	if (d.format === 'single_elim' && home === away) throw badRequest('Bracket games need a winner');
	if (m.status === 'final' && m.next_match_id && (await get("SELECT 1 FROM matches WHERE id = ? AND status = 'final'", m.next_match_id)))
		throw badRequest('The next round has already been played');
	const winner = home === away ? null : home > away ? m.home_team_id : m.away_team_id;
	const ready = await finish(matchId, winner, home, away);
	if (ready) await putOnSchedules(ready, user.id);
	// A corrected result: the next game (already on schedules) follows the new winner.
	else if (m.next_match_id) await putOnSchedules(m.next_match_id, user.id);
	// The official result is what both teams' records show.
	for (const ev of await all<{ id: string; team_id: string }>('SELECT id, team_id FROM events WHERE match_id = ?', matchId)) {
		const [us, them] = ev.team_id === m.home_team_id ? [home, away] : [away, home];
		await run(
			`INSERT INTO game_scores (event_id, us, them, status, updated_by, updated_at) VALUES (?, ?, ?, 'final', ?, ?)
			 ON CONFLICT (event_id) DO UPDATE SET us = excluded.us, them = excluded.them, status = 'final', updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
			ev.id,
			us,
			them,
			user.id,
			now()
		);
	}
	const names = await all<{ id: string; name: string }>('SELECT id, name FROM teams WHERE id IN (?, ?)', m.home_team_id, m.away_team_id);
	const label = (t: string) => names.find((n) => n.id === t)?.name ?? '';
	const body = `${label(m.home_team_id)} ${home}, ${label(m.away_team_id)} ${away}`;
	await notify([...(await teamAudience(m.home_team_id)), ...(await teamAudience(m.away_team_id))], { kind: 'league', title: tl("Final · {0}", [d.name]), body });
	return division(user, d.id);
}

export async function updateMatch(user: SessionUser, matchId: string, input: { startsAt?: unknown; endsAt?: unknown; locationName?: unknown; address?: unknown }) {
	const m = await get<{ division_id: string; starts_at: string | null; ends_at: string | null }>('SELECT division_id, starts_at, ends_at FROM matches WHERE id = ?', matchId);
	if (!m) throw notFound('Game not found');
	const d = await divisionRow(m.division_id);
	await requireOrg(user, d.org_id);
	const sets: [string, string | null][] = [];
	const start = typeof input.startsAt === 'string' && !Number.isNaN(Date.parse(input.startsAt)) ? new Date(input.startsAt).toISOString() : null;
	let end = typeof input.endsAt === 'string' && !Number.isNaN(Date.parse(input.endsAt)) ? new Date(input.endsAt).toISOString() : null;
	// Moving only the start keeps the game the same length.
	if (start && !end && m.starts_at && m.ends_at) end = new Date(Date.parse(start) + (Date.parse(m.ends_at) - Date.parse(m.starts_at))).toISOString();
	if (start && end && Date.parse(end) <= Date.parse(start)) throw badRequest('The game has to end after it starts');
	if (start) sets.push(['starts_at', start]);
	if (end) sets.push(['ends_at', end]);
	if (input.locationName !== undefined) sets.push(['location_name', clean(input.locationName) || null]);
	if (input.address !== undefined) sets.push(['address', clean(input.address, 200) || null]);
	for (const [col, v] of sets) {
		await run(`UPDATE matches SET ${col} = ? WHERE id = ?`, v, matchId);
		await run(`UPDATE events SET ${col} = ?, sequence = sequence + 1, updated_at = ? WHERE match_id = ?`, v, now(), matchId);
	}
	if (!sets.length) return division(user, d.id);
	if (start) await run('UPDATE events SET arrive_at = ? WHERE match_id = ?', new Date(Date.parse(start) - 30 * 60_000).toISOString(), matchId);
	// Both teams, anyone subbing, and the refs hear that the game moved.
	const events = await all<{ id: string; team_id: string }>('SELECT id, team_id FROM events WHERE match_id = ?', matchId);
	const who = new Set<string>();
	for (const e of events) {
		for (const u of await teamAudience(e.team_id)) who.add(u);
		for (const u of await subAudience(e.id)) who.add(u);
	}
	for (const r of await all<{ ref_user_id: string }>("SELECT ref_user_id FROM ref_assignments WHERE match_id = ? AND status IN ('requested','accepted','assigned')", matchId)) who.add(r.ref_user_id);
	const row = (await get<{ starts_at: string; location_name: string | null; home: string | null; away: string | null; tz: string | null }>(
		'SELECT m.starts_at, m.location_name, h.name home, a.name away, h.timezone tz FROM matches m LEFT JOIN teams h ON h.id = m.home_team_id LEFT JOIN teams a ON a.id = m.away_team_id WHERE m.id = ?',
		matchId
	))!;
	await notify([...who], {
		kind: 'event_changed',
		title: tl('Game moved: {0} vs. {1}', [row.home ?? '', row.away ?? '']),
		body: tl('{0}', [whenText({ starts_at: row.starts_at, team_timezone: row.tz ?? undefined })]),
		eventId: events[0]?.id
	}, { except: user.id });
	return division(user, d.id);
}

/** Divisions a coach's team could enter (same sport, registration open), for the team page. */
export async function divisionsForTeam(user: SessionUser, teamId: string) {
	if (!(await teamStaffRole(user.id, teamId))) return [];
	const team = (await get<{ sport: string }>('SELECT sport FROM teams WHERE id = ?', teamId))!;
	return all<{ divisionId: string; divisionName: string; leagueName: string; orgName: string; status: string | null }>(
		`SELECT d.id "divisionId", d.name "divisionName", l.name "leagueName", o.name "orgName", dt.status
		 FROM divisions d JOIN leagues l ON l.id = d.league_id JOIN organizations o ON o.id = l.org_id
		 LEFT JOIN division_teams dt ON dt.division_id = d.id AND dt.team_id = ?
		 WHERE l.sport = ? AND (l.registration_open = 1 OR dt.status IS NOT NULL) ORDER BY o.name, l.name, d.name`,
		teamId,
		team.sport
	);
}
