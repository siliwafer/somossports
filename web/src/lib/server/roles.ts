/**
 * Roles: one account can be a parent, a player, a coach, a ref and an
 * organizer. People pick what brought them here when they join; what they
 * actually do (coaching a team, running an organization) adds the rest.
 * The apps shape Today, Me and the setup checklist around these, and an
 * organizer can switch Today and Schedule into organizer mode for one of
 * their organizations.
 *
 * Also here: players offering to sub, free agents signing up for a league on
 * their own, and the organizer's day and field schedule.
 */
import { tl, t } from './locale.ts';
import { dateLocaleFor, type Locale } from '../i18n/core.ts';
import { teamZone } from './teams.ts';
import { all, get, run, now, id, inList, tx } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { ageOn, canManageRoster, canManageSchedule, canRsvpFor, isGuardian, myPlayerIds, requireNotSuspended, userTier, visibleTeamIds } from './policy.ts';
import { listEvents } from './events.ts';
import { orgRoles, requireOrg } from './orgs.ts';
import { myPayments, orgUnpaid, syncTeamPlayerFees } from './payments.ts';
import { formTodos, playerEligible } from './forms.ts';
import { listReports } from './chat.ts';
import { pendingLinksFor } from './links.ts';
import { notify } from './notify.ts';
import { createHousehold, KID_COLORS } from './households.ts';
import type { AvailableSub, FreeAgent, MyRoles, NeedsAnswer, OrgGame, OrgSchedule, OrgToday, Role, SetupStep, SubAvailability } from '../types.ts';

const ROLES: Role[] = ['parent', 'player', 'coach', 'ref', 'organizer'];
const n = async (sql: string, ...args: (string | number | null)[]) => Number((await get<{ n: number }>(sql, ...args))?.n ?? 0);

async function selfPlayerId(user: SessionUser) {
	if (user.playerId) return user.playerId;
	return (await get<{ id: string }>('SELECT id FROM players WHERE self_user_id = ?', user.id))?.id ?? null;
}

export async function myRoles(user: SessionUser): Promise<MyRoles> {
	const row = (await get<{ roles: string; onboarded_at: string | null; home_address: string | null }>('SELECT roles, onboarded_at, home_address FROM users WHERE id = ?', user.id))!;
	const picked = row.roles.split(',').filter((r): r is Role => ROLES.includes(r as Role));
	const self = await selfPlayerId(user);
	const kids = user.householdId && isGuardian(user) ? await n('SELECT COUNT(*) n FROM players WHERE household_id = ? AND self_user_id IS NULL', user.householdId) : 0;
	const coaching = await n('SELECT COUNT(*) n FROM team_staff WHERE user_id = ?', user.id);
	const reffing = await n('SELECT COUNT(*) n FROM referee_profiles WHERE user_id = ?', user.id);
	const orgs = await all<{ id: string; name: string }>('SELECT DISTINCT o.id, o.name FROM organizations o JOIN org_roles r ON r.org_id = o.id WHERE r.user_id = ? ORDER BY o.name', user.id);
	const actual = new Set<Role>(picked);
	if (kids) actual.add('parent');
	if (self) actual.add('player');
	if (coaching) actual.add('coach');
	if (reffing) actual.add('ref');
	if (orgs.length) actual.add('organizer');
	const roles = ROLES.filter((r) => actual.has(r));
	return { picked, roles, onboarded: !!row.onboarded_at || !!user.playerId, orgs, selfPlayerId: self, homeAddress: row.home_address, setup: await setupSteps(user, roles, { kids, self, coaching, reffing, orgs }) };
}

async function setupSteps(user: SessionUser, roles: Role[], s: { kids: number; self: string | null; coaching: number; reffing: number; orgs: { id: string }[] }): Promise<SetupStep[]> {
	const steps: SetupStep[] = [];
	const mine = await myPlayerIds(user);
	const onTeam = mine.length ? await n(`SELECT COUNT(*) n FROM roster WHERE player_id IN (${inList(mine)})`, ...mine) : 0;
	if (roles.includes('parent')) {
		steps.push({ id: 'add_kids', role: 'parent', title: t("Add your kids"), detail: t("So you can RSVP and see everyone’s games in one calendar."), href: '/family', done: s.kids > 0 });
		steps.push({ id: 'join_team', role: 'parent', title: t("Join your kid’s team"), detail: t("Use the coach’s invite code, or find a team near you."), href: '/me', done: onTeam > 0 });
	}
	// A kid's own login is a player already; subbing and league sign-ups are their parents' call.
	if (roles.includes('player') && !(user.playerId && userTier(user) !== 'adult')) {
		steps.push({ id: 'add_self', role: 'player', title: t("Add yourself as a player"), detail: t("So teams can put you on their roster."), href: '/me#subbing', done: !!s.self });
		const avail = await get('SELECT 1 FROM sub_availability WHERE user_id = ?', user.id);
		steps.push({ id: 'sub_availability', role: 'player', title: t("Say when you can sub"), detail: t("Teams that are short will see you’re available."), href: '/me#subbing', done: !!avail });
		const fa = s.self ? await n("SELECT COUNT(*) n FROM free_agents WHERE player_id = ? AND status != 'withdrawn'", s.self) : 0;
		steps.push({ id: 'find_league', role: 'player', title: t("Find a league or team"), detail: t("Sign up on your own and the league will place you on a team."), href: '/discover', done: fa > 0 || (!!s.self && (await n('SELECT COUNT(*) n FROM roster WHERE player_id = ?', s.self)) > 0) });
	}
	if (roles.includes('coach')) {
		steps.push({ id: 'start_team', role: 'coach', title: t("Start your team"), detail: t("You’ll get an invite code to share with families."), href: '/me', done: s.coaching > 0 });
		const families = await n('SELECT COUNT(*) n FROM roster r JOIN team_staff s ON s.team_id = r.team_id WHERE s.user_id = ?', user.id);
		steps.push({ id: 'invite_families', role: 'coach', title: t("Invite families"), detail: t("Share your team’s invite code so families can join."), href: '/me', done: families > 0 });
	}
	if (roles.includes('ref')) steps.push({ id: 'ref_profile', role: 'ref', title: t("Set up your ref profile"), detail: t("Sports and towns you ref in, so leagues can find you."), href: '/refs', done: s.reffing > 0 });
	if (roles.includes('organizer')) {
		steps.push({ id: 'create_org', role: 'organizer', title: t("Create your organization"), detail: t("Your rec center, league or school."), href: '/orgs', done: s.orgs.length > 0 });
		const leagues = s.orgs.length ? await n(`SELECT COUNT(*) n FROM leagues WHERE org_id IN (${inList(s.orgs.map((o) => o.id))})`, ...s.orgs.map((o) => o.id)) : 0;
		steps.push({ id: 'add_league', role: 'organizer', title: t("Add a league"), detail: t("Divisions by age and gender; teams sign up."), href: '/orgs', done: leagues > 0 });
		const published = s.orgs.length ? await n(`SELECT COUNT(*) n FROM organizations WHERE public = 1 AND id IN (${inList(s.orgs.map((o) => o.id))})`, ...s.orgs.map((o) => o.id)) : 0;
		steps.push({ id: 'publish', role: 'organizer', title: t("Publish your league page"), detail: t("Schedules, brackets and standings for your website."), href: '/orgs', done: published > 0 });
	}
	return steps;
}

/** Save what brought someone here (finishing onboarding). */
export async function saveRoles(user: SessionUser, roles: unknown) {
	const list = Array.isArray(roles) ? ROLES.filter((r) => roles.includes(r)) : [];
	if (!list.length) throw badRequest('Pick at least one');
	await run('UPDATE users SET roles = ?, onboarded_at = COALESCE(onboarded_at, ?) WHERE id = ?', list.join(','), now(), user.id);
	return myRoles(user);
}

/** An adult who plays: their own player record, in their household (made if they have none). */
export async function addSelfAsPlayer(user: SessionUser, input: { birthdate?: unknown }) {
	if (user.playerId) throw badRequest('You already have a player profile');
	if (await selfPlayerId(user)) return myRoles(user);
	const birthdate = typeof input.birthdate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.birthdate) ? input.birthdate : '';
	if (!birthdate || Date.parse(birthdate) > Date.now()) throw badRequest('Your birthday, YYYY-MM-DD');
	if (ageOn(birthdate) < 18) throw badRequest('Players under 18 are added by a parent from Family');
	const [first, ...rest] = user.name.trim().split(/\s+/);
	await tx(async () => {
		let household = user.householdId;
		if (!household) {
			household = await createHousehold(`${rest.at(-1) ?? first} household`);
			await run('UPDATE users SET household_id = ? WHERE id = ?', household, user.id);
			user.householdId = household;
		}
		const count = await n('SELECT COUNT(*) n FROM players WHERE household_id = ?', household);
		await run(
			'INSERT INTO players (id, household_id, first_name, last_name, birthdate, color, self_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
			id('ply'),
			household,
			first,
			rest.join(' ') || first,
			birthdate,
			KID_COLORS[count % KID_COLORS.length],
			user.id,
			now()
		);
	});
	return myRoles(user);
}

// ---------- Today: what's waiting on you ----------

export async function needsAnswer(user: SessionUser): Promise<{ needs: NeedsAnswer[]; kids: { id: string; firstName: string; color: string }[] }> {
	const needs: NeedsAnswer[] = [];
	const kids = user.householdId
		? (await all<{ id: string; first_name: string; color: string }>('SELECT id, first_name, color FROM players WHERE household_id = ? ORDER BY birthdate', user.householdId)).map((k) => ({ id: k.id, firstName: k.first_name, color: k.color }))
		: [];
	const kidOf = (pid: string | null) => kids.find((k) => k.id === pid);

	// RSVPs for the next week.
	const week = await listEvents(user, { scope: 'all', from: new Date().toISOString(), to: new Date(Date.now() + 7 * 86400_000).toISOString() });
	for (const e of week) {
		if (e.status !== 'scheduled') continue;
		for (const p of e.players.filter((p) => p.canRsvp && !p.rsvp))
			needs.push({ kind: 'rsvp', id: `${e.id}:${p.id}`, title: e.displayTitle, detail: t("Is {0} going?", [p.firstName]), playerId: p.id, playerName: p.firstName, color: p.color, eventId: e.id, startsAt: e.startsAt, amountCents: null, href: `/events/${e.id}` });
	}
	// Payments.
	for (const l of (await myPayments(user)).due.filter((l) => l.canPay))
		needs.push({ kind: 'payment', id: l.id, title: l.title, detail: `${l.from}${l.playerName ? ` · ${l.playerName}` : ''}`, playerId: null, playerName: l.playerName, color: null, eventId: null, startsAt: l.dueAt, amountCents: l.amountCents, href: '/payments' });
	// Forms.
	for (const ft of await formTodos(user))
		needs.push({ kind: 'form', id: `${ft.form.id}:${ft.playerId}`, title: ft.form.title, detail: t("{0} · for {1}", [ft.form.from, ft.playerName]), playerId: ft.playerId, playerName: ft.playerName, color: kidOf(ft.playerId)?.color ?? null, eventId: null, startsAt: null, amountCents: null, href: `/forms/${ft.form.id}?player=${ft.playerId}` });
	// Requests for coaches, refs and organizers.
	const teams = await visibleTeamIds(user);
	const managed: string[] = [];
	for (const t of teams) if (await canManageSchedule(user, t)) managed.push(t);
	if (managed.length) {
		for (const r of await all<{ team_id: string; name: string; n: number }>(
			`SELECT j.team_id, t.name, COUNT(*)::int n FROM join_requests j JOIN teams t ON t.id = j.team_id WHERE j.status = 'pending' AND j.team_id IN (${inList(managed)}) GROUP BY j.team_id, t.name`,
			...managed
		))
			needs.push({ kind: 'join_request', id: `join:${r.team_id}`, title: t(Number(r.n) === 1 ? '1 family wants to join' : '{0} families want to join', [r.n]), detail: r.name, playerId: null, playerName: null, color: null, eventId: null, startsAt: null, amountCents: null, href: `/teams/${r.team_id}` });
		for (const r of await all<{ event_id: string; name: string; n: number; starts_at: string }>(
			`SELECT r.event_id, t.name, COUNT(*)::int n, e.starts_at FROM sub_offers o JOIN sub_requests r ON r.id = o.request_id JOIN teams t ON t.id = r.team_id JOIN events e ON e.id = r.event_id
			 WHERE o.status = 'pending' AND r.status = 'open' AND r.team_id IN (${inList(managed)}) GROUP BY r.event_id, t.name, e.starts_at`,
			...managed
		))
			needs.push({ kind: 'sub_offer', id: `sub:${r.event_id}`, title: t(Number(r.n) === 1 ? '1 offer to sub' : '{0} offers to sub', [r.n]), detail: r.name, playerId: null, playerName: null, color: null, eventId: r.event_id, startsAt: r.starts_at, amountCents: null, href: `/events/${r.event_id}` });
	}
	for (const r of await all<{ id: string; event_id: string | null; starts_at: string | null; label: string | null }>(
		`SELECT a.id, COALESCE(a.event_id, (SELECT e.id FROM events e WHERE e.match_id = a.match_id LIMIT 1)) event_id, COALESCE(e.starts_at, m.starts_at) starts_at,
		   COALESCE(t.name || ' vs. ' || e.opponent, h.name || ' vs. ' || aw.name) label
		 FROM ref_assignments a LEFT JOIN events e ON e.id = a.event_id LEFT JOIN teams t ON t.id = e.team_id
		 LEFT JOIN matches m ON m.id = a.match_id LEFT JOIN teams h ON h.id = m.home_team_id LEFT JOIN teams aw ON aw.id = m.away_team_id
		 WHERE a.ref_user_id = ? AND a.status = 'requested'`,
		user.id
	))
		needs.push({ kind: 'ref_request', id: r.id, title: t("Can you ref?"), detail: r.label ?? 'A game', playerId: null, playerName: null, color: null, eventId: r.event_id, startsAt: r.starts_at, amountCents: null, href: '/refs' });
	for (const r of await all<{ org_id: string; division_id: string; name: string; n: number }>(
		`SELECT l.org_id, d.id division_id, d.name, COUNT(*)::int n FROM division_teams dt JOIN divisions d ON d.id = dt.division_id JOIN leagues l ON l.id = d.league_id
		 JOIN org_roles r ON r.org_id = l.org_id AND r.user_id = ? AND r.role IN ('admin','scheduler') WHERE dt.status = 'pending' GROUP BY l.org_id, d.id, d.name`,
		user.id
	))
		needs.push({ kind: 'registration', id: `reg:${r.division_id}`, title: t(Number(r.n) === 1 ? '1 team wants in' : '{0} teams want in', [r.n]), detail: r.name, playerId: null, playerName: null, color: null, eventId: null, startsAt: null, amountCents: null, href: `/orgs/${r.org_id}` });
	for (const r of await all<{ org_id: string; division_id: string; name: string; n: number }>(
		`SELECT l.org_id, d.id division_id, d.name, COUNT(*)::int n FROM free_agents f JOIN divisions d ON d.id = f.division_id JOIN leagues l ON l.id = d.league_id
		 JOIN org_roles r ON r.org_id = l.org_id AND r.user_id = ? AND r.role IN ('admin','scheduler') WHERE f.status = 'waiting' GROUP BY l.org_id, d.id, d.name`,
		user.id
	))
		needs.push({ kind: 'free_agent', id: `fa:${r.division_id}`, title: t(Number(r.n) === 1 ? '1 player needs a team' : '{0} players need a team', [r.n]), detail: r.name, playerId: null, playerName: null, color: null, eventId: null, startsAt: null, amountCents: null, href: `/orgs/${r.org_id}` });
	// Families a coach imported with your (confirmed) email, waiting for you to say they're yours.
	for (const l of await pendingLinksFor(user))
		needs.push({ kind: 'family_link', id: `link:${l.code}`, title: t(l.count === 1 ? 'Is {0} yours?' : 'Are {0} yours?', [l.kids]), detail: t('Added to {0}. Link them to your family.', [l.teamName]), playerId: null, playerName: null, color: null, eventId: null, startsAt: null, amountCents: null, href: `/link/${l.code}` });
	// Coaches: imported families nobody has invited yet.
	const coached: string[] = [];
	for (const tid of teams) if (await canManageRoster(user, tid)) coached.push(tid);
	if (coached.length)
		for (const r of await all<{ team_id: string; name: string; n: number }>(
			`SELECT l.team_id, t.name, COUNT(*)::int n FROM family_links l JOIN teams t ON t.id = l.team_id WHERE l.status = 'unsent' AND l.team_id IN (${inList(coached)}) GROUP BY l.team_id, t.name`,
			...coached
		))
			needs.push({ kind: 'families', id: `families:${r.team_id}`, title: t(Number(r.n) === 1 ? '1 family to invite' : '{0} families to invite', [r.n]), detail: r.name, playerId: null, playerName: null, color: null, eventId: null, startsAt: null, amountCents: null, href: `/teams/${r.team_id}/families` });
	const reports = await listReports(user);
	if (reports.length)
		needs.push({ kind: 'report', id: 'reports', title: t(reports.length === 1 ? '1 reported message' : '{0} reported messages', [reports.length]), detail: t("Review what was reported in chat"), playerId: null, playerName: null, color: null, eventId: null, startsAt: null, amountCents: null, href: '/chat/reports' });

	const rank: Record<NeedsAnswer['kind'], number> = { report: 0, ref_request: 1, rsvp: 2, payment: 3, form: 4, sub_offer: 5, join_request: 6, registration: 7, free_agent: 8, family_link: 1, families: 6 };
	// Kids waiting to be linked come first: until then the parent sees nothing of the team.
	const first = (n: NeedsAnswer) => (n.kind === 'family_link' ? 0 : 1);
	needs.sort((a, b) => first(a) - first(b) || (a.startsAt ?? '9').localeCompare(b.startsAt ?? '9') || rank[a.kind] - rank[b.kind]);
	return { needs: needs.slice(0, 40), kids };
}

// ---------- Subbing and free agents ----------

export async function getSubAvailability(user: SessionUser): Promise<SubAvailability> {
	const r = await get<{ player_id: string; sports: string; positions: string | null; city: string | null; max_miles: number | null; available: number }>('SELECT * FROM sub_availability WHERE user_id = ?', user.id);
	return r
		? { available: !!r.available, playerId: r.player_id, sports: r.sports.split(',').filter(Boolean), positions: r.positions, city: r.city, maxMiles: r.max_miles === null ? null : Number(r.max_miles) }
		: { available: false, playerId: await selfPlayerId(user), sports: [], positions: null, city: null, maxMiles: null };
}

export async function setSubAvailability(user: SessionUser, input: { available?: unknown; playerId?: unknown; sports?: unknown; positions?: unknown; city?: unknown; maxMiles?: unknown }) {
	const playerId = typeof input.playerId === 'string' && input.playerId ? input.playerId : await selfPlayerId(user);
	if (!playerId || !(await canRsvpFor(user, playerId))) throw badRequest('Choose who will play');
	const sports = Array.isArray(input.sports) ? input.sports.filter((s): s is string => typeof s === 'string' && /^[a-z][a-z -]{1,30}$/.test(s)).slice(0, 10) : [];
	if (input.available !== false && !sports.length) throw badRequest('Pick at least one sport');
	const miles = Number(input.maxMiles);
	await run(
		`INSERT INTO sub_availability (user_id, player_id, sports, positions, city, max_miles, available, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT (user_id) DO UPDATE SET player_id = excluded.player_id, sports = excluded.sports, positions = excluded.positions, city = excluded.city,
		   max_miles = excluded.max_miles, available = excluded.available, updated_at = excluded.updated_at`,
		user.id,
		playerId,
		sports.join(','),
		typeof input.positions === 'string' ? input.positions.trim().slice(0, 100) || null : null,
		typeof input.city === 'string' ? input.city.trim().slice(0, 60) || null : null,
		Number.isInteger(miles) && miles > 0 && miles <= 200 ? miles : null,
		input.available === false ? 0 : 1,
		now()
	);
	return getSubAvailability(user);
}

/** People available to sub in this team's sport (for its coach), not already on the team. */
export async function availableSubs(user: SessionUser, teamId: string): Promise<AvailableSub[]> {
	if (!(await canManageSchedule(user, teamId))) throw forbidden();
	const team = (await get<{ sport: string }>('SELECT sport FROM teams WHERE id = ?', teamId))!;
	const rows = await all<{ user_id: string; name: string; player_id: string; birthdate: string; sports: string; positions: string | null; city: string | null }>(
		`SELECT a.user_id, p.first_name || ' ' || p.last_name name, a.player_id, p.birthdate, a.sports, a.positions, a.city
		 FROM sub_availability a JOIN players p ON p.id = a.player_id
		 WHERE a.available = 1 AND (',' || a.sports || ',') LIKE ? AND a.user_id != ?
		   AND NOT EXISTS (SELECT 1 FROM roster r WHERE r.team_id = ? AND r.player_id = a.player_id) ORDER BY a.updated_at DESC LIMIT 50`,
		`%,${team.sport},%`,
		user.id,
		teamId
	);
	// Kids (under 18) are listed only to coaches in their own club or league, with a last initial.
	const near = async (playerId: string) =>
		!!(await get(
			`SELECT 1 FROM roster r JOIN teams pt ON pt.id = r.team_id JOIN teams me ON me.id = ?
			 WHERE r.player_id = ? AND (
			   (pt.club_id IS NOT NULL AND pt.club_id = me.club_id)
			   OR EXISTS (SELECT 1 FROM division_teams a JOIN divisions da ON da.id = a.division_id JOIN leagues la ON la.id = da.league_id
			              JOIN leagues lb ON lb.org_id = la.org_id JOIN divisions db ON db.league_id = lb.id JOIN division_teams b ON b.division_id = db.id
			              WHERE a.team_id = pt.id AND b.team_id = me.id))`,
			teamId,
			playerId
		));
	const out: AvailableSub[] = [];
	for (const r of rows) {
		const age = ageOn(r.birthdate);
		if (age < 18 && !(await near(r.player_id))) continue;
		const [first, ...rest] = r.name.split(' ');
		const name = age < 18 && rest.length ? `${first} ${rest.join(' ').charAt(0)}.` : r.name;
		out.push({ userId: r.user_id, name, playerId: r.player_id, age, sports: r.sports.split(','), positions: r.positions, city: r.city });
	}
	return out;
}

/** A coach invites an available player to offer on their open sub request. */
export async function inviteSub(user: SessionUser, requestId: string, userId: unknown) {
	const r = await get<{ team_id: string; event_id: string; team_name: string; starts_at: string }>(
		"SELECT r.team_id, r.event_id, t.name team_name, e.starts_at FROM sub_requests r JOIN teams t ON t.id = r.team_id JOIN events e ON e.id = r.event_id WHERE r.id = ? AND r.status = 'open'",
		requestId
	);
	if (!r) throw notFound('That sub request is closed');
	if (!(await canManageSchedule(user, r.team_id))) throw forbidden();
	if (typeof userId !== 'string' || !(await get('SELECT 1 FROM sub_availability WHERE user_id = ? AND available = 1', userId))) throw badRequest('They aren’t available to sub');
	const zone = await teamZone(r.team_id);
	const when = (l: Locale) => new Date(r.starts_at).toLocaleDateString(dateLocaleFor(l), { weekday: 'short', month: 'short', day: 'numeric', timeZone: zone });
	await notify([userId], { kind: 'sub_request', title: tl("{0} could use you", [r.team_name]), body: tl("They need a sub {0}. Open Find a team to offer.", [when]) });
}

const FA_SELECT = `SELECT f.*, d.name division_name, l.name league_name, o.name org_name, p.first_name || ' ' || p.last_name player_name, p.birthdate, t.name team_name
	FROM free_agents f JOIN divisions d ON d.id = f.division_id JOIN leagues l ON l.id = d.league_id JOIN organizations o ON o.id = l.org_id
	JOIN players p ON p.id = f.player_id LEFT JOIN teams t ON t.id = f.team_id`;

type FaRow = { id: string; division_id: string; division_name: string; league_name: string; org_name: string; player_id: string; player_name: string; birthdate: string; positions: string | null; note: string | null; status: FreeAgent['status']; team_id: string | null; team_name: string | null; user_id: string; created_at: string };

const toFa = (user: SessionUser, f: FaRow): FreeAgent => ({
	id: f.id,
	divisionId: f.division_id,
	divisionName: f.division_name,
	leagueName: f.league_name,
	orgName: f.org_name,
	playerId: f.player_id,
	playerName: f.player_name,
	age: ageOn(f.birthdate),
	positions: f.positions,
	note: f.note,
	status: f.status,
	teamId: f.team_id,
	teamName: f.team_name,
	mine: f.user_id === user.id,
	createdAt: f.created_at
});

export async function myFreeAgents(user: SessionUser): Promise<FreeAgent[]> {
	const mine = await myPlayerIds(user);
	if (!mine.length) return [];
	return (await all<FaRow>(`${FA_SELECT} WHERE f.player_id IN (${inList(mine)}) AND f.status != 'withdrawn' ORDER BY f.created_at DESC`, ...mine)).map((f) => toFa(user, f));
}

/** Sign up for a division on your own (or your teen); the organizer places you on a team. */
export async function signUpFreeAgent(user: SessionUser, divisionId: string, input: { playerId?: unknown; positions?: unknown; note?: unknown }) {
	const d = await get<{ league_id: string; registration_open: number; org_id: string; name: string; league_name: string }>(
		'SELECT d.league_id, l.registration_open, l.org_id, d.name, l.name league_name FROM divisions d JOIN leagues l ON l.id = d.league_id WHERE d.id = ?',
		divisionId
	);
	if (!d) throw notFound('Division not found');
	if (!d.registration_open) throw badRequest('Registration for this league is closed');
	requireNotSuspended(user);
	const playerId = typeof input.playerId === 'string' && input.playerId ? input.playerId : await selfPlayerId(user);
	if (!playerId || !(await canRsvpFor(user, playerId))) throw badRequest('Add yourself as a player first, or pick one of your players');
	const p = (await get<{ birthdate: string; first_name: string }>('SELECT birthdate, first_name FROM players WHERE id = ?', playerId))!;
	if (!(await playerEligible(divisionId, p.birthdate))) throw badRequest(`${p.first_name} isn’t in this division’s age range`);
	const before = await get<{ status: string }>('SELECT status FROM free_agents WHERE division_id = ? AND player_id = ?', divisionId, playerId);
	if (before?.status === 'placed') throw badRequest(`${p.first_name} is already on a team in this division`);
	await run(
		`INSERT INTO free_agents (id, division_id, player_id, user_id, positions, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'waiting', ?)
		 ON CONFLICT (division_id, player_id) DO UPDATE SET status = 'waiting', positions = excluded.positions, note = excluded.note, team_id = NULL`,
		id('fa'),
		divisionId,
		playerId,
		user.id,
		typeof input.positions === 'string' ? input.positions.trim().slice(0, 100) || null : null,
		typeof input.note === 'string' ? input.note.trim().slice(0, 300) || null : null,
		now()
	);
	const admins = (await all<{ user_id: string }>("SELECT user_id FROM org_roles WHERE org_id = ? AND role IN ('admin','scheduler')", d.org_id)).map((r) => r.user_id);
	await notify(admins, { kind: 'free_agent', title: tl("{0}: a player signed up", [d.league_name]), body: tl("{0} wants a team in {1}.", [p.first_name, d.name]) });
	return myFreeAgents(user);
}

export async function withdrawFreeAgent(user: SessionUser, faId: string) {
	const f = await get<FaRow>(`${FA_SELECT} WHERE f.id = ?`, faId);
	if (!f || !(await canRsvpFor(user, f.player_id))) throw notFound('Sign-up not found');
	if (f.status === 'placed') throw badRequest('You’re already on a team. Ask the coach to take you off the roster.');
	await run("UPDATE free_agents SET status = 'withdrawn' WHERE id = ?", faId);
}

export async function divisionFreeAgents(user: SessionUser, divisionId: string): Promise<FreeAgent[]> {
	const d = await get<{ org_id: string }>('SELECT l.org_id FROM divisions d JOIN leagues l ON l.id = d.league_id WHERE d.id = ?', divisionId);
	if (!d) throw notFound('Division not found');
	// Free agents are often kids: only the people who place them see the list.
	if (!(await orgRoles(user.id, d.org_id)).some((r) => r === 'admin' || r === 'scheduler')) throw forbidden();
	return (await all<FaRow>(`${FA_SELECT} WHERE f.division_id = ? AND f.status != 'withdrawn' ORDER BY f.status DESC, f.created_at`, divisionId)).map((f) => toFa(user, f));
}

/** The organizer puts a free agent on a team in the division: they join its roster. */
export async function placeFreeAgent(user: SessionUser, faId: string, teamId: unknown) {
	const f = await get<FaRow>(`${FA_SELECT} WHERE f.id = ?`, faId);
	if (!f) throw notFound('Sign-up not found');
	const d = (await get<{ org_id: string }>('SELECT l.org_id FROM divisions d JOIN leagues l ON l.id = d.league_id WHERE d.id = ?', f.division_id))!;
	await requireOrg(user, d.org_id);
	if (f.status !== 'waiting') throw badRequest(f.status === 'placed' ? 'They’re already on a team' : 'They withdrew their sign-up');
	if (typeof teamId !== 'string' || !(await get("SELECT 1 FROM division_teams WHERE division_id = ? AND team_id = ? AND status = 'accepted'", f.division_id, teamId)))
		throw badRequest('Pick a team that’s in this division');
	await tx(async () => {
		await run('INSERT INTO roster (team_id, player_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', teamId, f.player_id, now());
		await run("UPDATE free_agents SET status = 'placed', team_id = ? WHERE id = ?", teamId, faId);
	});
	await syncTeamPlayerFees(teamId).catch((err) => console.error('[payments]', err));
	const team = (await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId))!;
	const family = (await all<{ id: string }>(
		'SELECT u.id FROM players p JOIN users u ON (u.household_id = p.household_id AND u.player_id IS NULL) OR u.player_id = p.id WHERE p.id = ?',
		f.player_id
	)).map((r) => r.id);
	const staff = (await all<{ user_id: string }>('SELECT user_id FROM team_staff WHERE team_id = ?', teamId)).map((r) => r.user_id);
	await notify(family, { kind: 'free_agent', title: tl("You’re on {0}", [team.name]), body: tl("{0} placed {1} on {2}. Their schedule is on your calendar now.", [f.league_name, f.player_name.split(' ')[0], team.name]) });
	await notify(staff, { kind: 'free_agent', title: tl("New player: {0}", [f.player_name]), body: tl("{0} placed them on {1}.", [f.league_name, team.name]) });
	return divisionFreeAgents(user, f.division_id);
}

// ---------- Organizer mode ----------

interface MatchRow {
	id: string;
	division_id: string;
	division_name: string;
	league_name: string;
	sport: string;
	round: number;
	starts_at: string | null;
	ends_at: string | null;
	location_name: string | null;
	address: string | null;
	home_team_id: string | null;
	home_name: string | null;
	home_color: string | null;
	away_team_id: string | null;
	away_name: string | null;
	away_color: string | null;
	home_score: number | null;
	away_score: number | null;
	status: OrgGame['status'];
}

const MATCH_SELECT = `SELECT m.*, d.name division_name, l.name league_name, l.sport, h.name home_name, h.color home_color, a.name away_name, a.color away_color
	FROM matches m JOIN divisions d ON d.id = m.division_id JOIN leagues l ON l.id = d.league_id
	LEFT JOIN teams h ON h.id = m.home_team_id LEFT JOIN teams a ON a.id = m.away_team_id`;

async function toGames(all_: MatchRow[]): Promise<OrgGame[]> {
	// A bye isn't a game anyone plays.
	const rows = all_.filter((m) => !(m.status === 'final' && (!m.home_team_id || !m.away_team_id)));
	const ids = rows.map((r) => r.id);
	const refs = ids.length
		? await all<{ id: string; match_id: string; name: string; status: string }>(
				`SELECT a.id, a.match_id, u.name, a.status FROM ref_assignments a JOIN users u ON u.id = a.ref_user_id WHERE a.match_id IN (${inList(ids)}) AND a.status IN ('requested','accepted','assigned')`,
				...ids
			)
		: [];
	const live = ids.length
		? await all<{ match_id: string; team_id: string; us: number; them: number; period: string | null; status: string }>(
				`SELECT e.match_id, e.team_id, s.us, s.them, s.period, s.status FROM events e JOIN game_scores s ON s.event_id = e.id WHERE e.match_id IN (${inList(ids)})`,
				...ids
			)
		: [];
	return rows.map((m) => {
		const l = live.find((x) => x.match_id === m.id && x.status === 'live');
		const fromHome = l && l.team_id === m.home_team_id;
		return {
			matchId: m.id,
			divisionId: m.division_id,
			divisionName: m.division_name,
			leagueName: m.league_name,
			sport: m.sport,
			round: Number(m.round),
			startsAt: m.starts_at,
			endsAt: m.ends_at,
			locationName: m.location_name,
			address: m.address,
			home: m.home_team_id ? { teamId: m.home_team_id, name: m.home_name!, color: m.home_color! } : null,
			away: m.away_team_id ? { teamId: m.away_team_id, name: m.away_name!, color: m.away_color! } : null,
			homeScore: m.home_score === null ? null : Number(m.home_score),
			awayScore: m.away_score === null ? null : Number(m.away_score),
			status: m.status,
			refs: refs.filter((r) => r.match_id === m.id).map((r) => ({ id: r.id, name: r.name, status: r.status })),
			live: l ? { home: Number(fromHome ? l.us : l.them), away: Number(fromHome ? l.them : l.us), period: l.period } : null
		};
	});
}

async function requireOrgMember(user: SessionUser, orgId: string) {
	if (!(await orgRoles(user.id, orgId)).length) throw forbidden('Organizer mode is for the organization’s staff');
	const o = await get<{ id: string; name: string; slug: string | null; public: number }>('SELECT id, name, slug, public FROM organizations WHERE id = ?', orgId);
	if (!o) throw notFound('Organization not found');
	return o;
}

/** The organizer's day: every game on every field, scores to enter, games without a ref, and who's waiting. */
export async function orgToday(user: SessionUser, orgId: string, range: { from?: string | null; to?: string | null }): Promise<OrgToday> {
	const o = await requireOrgMember(user, orgId);
	// Gate and ticketing staff get the day's games; registrations, free agents (kids) and money are for admins and schedulers.
	const roles = await orgRoles(user.id, orgId);
	const runsLeague = roles.some((r) => r === 'admin' || r === 'scheduler');
	const from = range.from && !Number.isNaN(Date.parse(range.from)) ? new Date(range.from).toISOString() : new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
	const to = range.to && !Number.isNaN(Date.parse(range.to)) ? new Date(range.to).toISOString() : new Date(Date.parse(from) + 86400_000).toISOString();
	const today = await all<MatchRow>(`${MATCH_SELECT} WHERE l.org_id = ? AND m.starts_at >= ? AND m.starts_at < ? AND m.status != 'cancelled' ORDER BY m.starts_at, m.location_name`, orgId, from, to);
	const toEnter = await all<MatchRow>(
		`${MATCH_SELECT} WHERE l.org_id = ? AND m.status = 'scheduled' AND m.ends_at < ? AND m.home_team_id IS NOT NULL AND m.away_team_id IS NOT NULL ORDER BY m.starts_at LIMIT 30`,
		orgId,
		new Date().toISOString()
	);
	const noRef = await all<MatchRow>(
		`${MATCH_SELECT} WHERE l.org_id = ? AND m.status = 'scheduled' AND m.starts_at BETWEEN ? AND ?
		 AND NOT EXISTS (SELECT 1 FROM ref_assignments a WHERE a.match_id = m.id AND a.status IN ('accepted','assigned')) ORDER BY m.starts_at LIMIT 30`,
		orgId,
		new Date().toISOString(),
		new Date(Date.now() + 14 * 86400_000).toISOString()
	);
	const regs = !runsLeague ? [] : await all<{ division_id: string; division_name: string; league_name: string; team_id: string; team_name: string; created_at: string }>(
		`SELECT d.id division_id, d.name division_name, l.name league_name, t.id team_id, t.name team_name, dt.created_at FROM division_teams dt
		 JOIN divisions d ON d.id = dt.division_id JOIN leagues l ON l.id = d.league_id JOIN teams t ON t.id = dt.team_id
		 WHERE l.org_id = ? AND dt.status = 'pending' ORDER BY dt.created_at`,
		orgId
	);
	const fas = !runsLeague ? [] : await all<FaRow>(`${FA_SELECT} WHERE l.org_id = ? AND f.status = 'waiting' ORDER BY f.created_at`, orgId);
	const channel = await get<{ id: string }>("SELECT id FROM channels WHERE org_id = ? AND kind = 'org'", orgId);
	return {
		org: { id: o.id, name: o.name, slug: o.slug, public: !!o.public },
		date: from,
		games: await toGames(today),
		scoresToEnter: await toGames(toEnter),
		needRefs: await toGames(noRef),
		registrations: regs.map((r) => ({ divisionId: r.division_id, divisionName: r.division_name, leagueName: r.league_name, teamId: r.team_id, teamName: r.team_name, createdAt: r.created_at })),
		freeAgents: fas.map((f) => toFa(user, f)),
		unpaid: runsLeague ? await orgUnpaid(orgId) : { count: 0, cents: 0 },
		channelId: channel?.id ?? null
	};
}

/** Every game in a date range, with the fields used, for the organizer's field-by-day grid. */
export async function orgSchedule(user: SessionUser, orgId: string, range: { from?: string | null; to?: string | null }): Promise<OrgSchedule> {
	await requireOrgMember(user, orgId);
	const from = range.from && !Number.isNaN(Date.parse(range.from)) ? new Date(range.from).toISOString() : new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
	const to = range.to && !Number.isNaN(Date.parse(range.to)) ? new Date(range.to).toISOString() : new Date(Date.parse(from) + 7 * 86400_000).toISOString();
	const rows = await all<MatchRow>(`${MATCH_SELECT} WHERE l.org_id = ? AND m.starts_at >= ? AND m.starts_at < ? ORDER BY m.starts_at, m.location_name`, orgId, from, to);
	const games = await toGames(rows);
	return { from, to, locations: [...new Set(games.map((g) => g.locationName ?? t('No field set')))].sort(), games };
}

