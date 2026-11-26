/**
 * The Today tab: today's games and practices for you and your family (and
 * any you sub in), games you ref, who's streaming right now, and anything
 * waiting on you.
 */
import { all, get, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { canManageSchedule, isGuardian, teamAccess, userTier, visibleTeamIds } from './policy.ts';
import { listEvents } from './events.ts';
import { myRefGames } from './refs.ts';
import { mediaMode } from './media.ts';
import { scoresFor } from './scores.ts';
import { needsAnswer } from './roles.ts';
import { scannableEvents } from './checkin.ts';
import type { Today, TodayEvent } from '../types.ts';

const HOUR = 3600_000;

export async function today(user: SessionUser, range: { from?: string | null; to?: string | null }): Promise<Today> {
	// The client sends its own midnight-to-midnight so "today" is the user's day.
	const from = range.from && !Number.isNaN(Date.parse(range.from)) ? new Date(range.from).toISOString() : new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
	const to = range.to && !Number.isNaN(Date.parse(range.to)) ? new Date(range.to).toISOString() : new Date(Date.parse(from) + 86400_000).toISOString();
	const events = await listEvents(user, { scope: 'all', from, to });
	const ids = events.map((e) => e.id);
	const counts = ids.length
		? await all<{ event_id: string; live: number; ready: number }>(
				`SELECT event_id, SUM(CASE WHEN status = 'live' THEN 1 ELSE 0 END)::int live, SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END)::int ready
				 FROM streams WHERE event_id IN (${inList(ids)}) GROUP BY event_id`,
				...ids
			)
		: [];
	const streaming = !!mediaMode();
	const scores = await scoresFor(ids);
	const out: TodayEvent[] = [];
	for (const e of events) {
		const c = counts.find((x) => x.event_id === e.id);
		const access = e.asSub ? null : await teamAccess(user, e.teamId);
		const parentOrCoach = access === 'staff' || access === 'club' || (access === 'family' && isGuardian(user));
		const t = Date.now();
		const inWindow = e.status === 'scheduled' && t >= Date.parse(e.startsAt) - HOUR && t <= Date.parse(e.endsAt) + HOUR;
		out.push({ ...e, liveStreams: Number(c?.live ?? 0), recordings: Number(c?.ready ?? 0), canGoLive: streaming && parentOrCoach && inWindow, asSub: !!e.asSub, score: scores.get(e.id) ?? null });
	}
	const teams = await visibleTeamIds(user);
	const liveNow = teams.length
		? await all<{ stream_id: string; event_id: string; title: string | null; opponent: string | null; team_name: string; team_color: string; started_by: string | null; started_at: string }>(
				`SELECT s.id stream_id, s.event_id, e.title, e.opponent, t.name team_name, t.color team_color, u.name started_by, s.started_at
				 FROM streams s JOIN events e ON e.id = s.event_id JOIN teams t ON t.id = e.team_id LEFT JOIN users u ON u.id = s.started_by
				 WHERE s.status = 'live' AND e.team_id IN (${inList(teams)}) ORDER BY s.started_at DESC`,
				...teams
			)
		: [];
	const manage: string[] = [];
	for (const t of teams) if (await canManageSchedule(user, t)) manage.push(t);
	const n = async (sql: string, ...args: string[]) => Number((await get<{ n: number }>(sql, ...args))?.n ?? 0);
	const { needs, kids } = await needsAnswer(user);
	return {
		date: from,
		needs,
		kids,
		events: out,
		refGames: await myRefGames(user, { from, to }),
		// Ticketed events today that you can scan in (staff can be players too).
		scanEvents: await scannableEvents(user, { from, to }),
		liveNow: liveNow.map((s) => ({
			streamId: s.stream_id,
			eventId: s.event_id,
			title: s.opponent ? `${s.team_name} vs. ${s.opponent}` : `${s.team_name}${s.title ? `: ${s.title}` : ''}`,
			teamName: s.team_name,
			teamColor: s.team_color,
			startedBy: s.started_by,
			startedAt: s.started_at
		})),
		// Subbing is for adults and their parents, not a kid's own login.
		openSubRequests: user.playerId && userTier(user) !== 'adult' ? 0 : await n(
			"SELECT COUNT(*) n FROM sub_requests r JOIN events e ON e.id = r.event_id WHERE r.status = 'open' AND e.status = 'scheduled' AND e.starts_at BETWEEN ? AND ?",
			new Date().toISOString(),
			new Date(Date.now() + 7 * 86400_000).toISOString()
		),
		pending: {
			joinRequests: manage.length ? await n(`SELECT COUNT(*) n FROM join_requests WHERE status = 'pending' AND team_id IN (${inList(manage)})`, ...manage) : 0,
			subOffers: teams.length
				? await n(`SELECT COUNT(*) n FROM sub_offers o JOIN sub_requests r ON r.id = o.request_id WHERE o.status = 'pending' AND r.status = 'open' AND r.team_id IN (${inList(manage.length ? manage : teams)})`, ...(manage.length ? manage : teams))
				: 0,
			refRequests: await n("SELECT COUNT(*) n FROM ref_assignments WHERE ref_user_id = ? AND status = 'requested'", user.id),
			divisionRequests: await n(
				"SELECT COUNT(*) n FROM division_teams dt JOIN divisions d ON d.id = dt.division_id JOIN leagues l ON l.id = d.league_id JOIN org_roles r ON r.org_id = l.org_id WHERE dt.status = 'pending' AND r.user_id = ? AND r.role IN ('admin','scheduler')",
				user.id
			)
		}
	};
}
