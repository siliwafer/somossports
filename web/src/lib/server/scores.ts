/**
 * Live score and stats. A scorekeeper (team staff, a ref on the game, or
 * someone the coach hands the book to) keeps the running score from the
 * team's side: us and them. Tapping a scoring stat ("Goal, Mia") adds to the
 * score. When the game goes final, a league game's result is recorded on
 * the bracket, and the team gets a recap built from the score, the stats and
 * the coach's video tags.
 */
import { tl, t } from './locale.ts';
import { all, get, run, now, id, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { canManageSchedule, requireTeamAccess } from './policy.ts';
import { requireEvent, guestAccess, type EventRow } from './events.ts';
import { finish, putOnSchedules } from './orgs.ts';
import { notify, teamAudience } from './notify.ts';
import { periods, statKinds } from '../sports.ts';
import type { GameSheet, LiveScore, PastGame, Standing, StatEntry, TeamStats } from '../types.ts';

interface ScoreRow {
	event_id: string;
	us: number;
	them: number;
	period: string | null;
	status: 'live' | 'final';
	updated_at: string;
}

const toScore = (s: ScoreRow, e: Pick<EventRow, 'team_name' | 'opponent'>): LiveScore => ({
	eventId: s.event_id,
	us: Number(s.us),
	them: Number(s.them),
	period: s.period,
	status: s.status,
	teamName: e.team_name,
	opponent: e.opponent,
	updatedAt: s.updated_at
});

/** Live or final scores for a set of events (for Today and the schedule). */
export async function scoresFor(eventIds: string[]): Promise<Map<string, LiveScore>> {
	if (!eventIds.length) return new Map();
	const rows = await all<ScoreRow & { team_name: string; opponent: string | null }>(
		`SELECT s.*, t.name team_name, e.opponent FROM game_scores s JOIN events e ON e.id = s.event_id JOIN teams t ON t.id = e.team_id
		 WHERE s.event_id IN (${inList(eventIds)})`,
		...eventIds
	);
	return new Map(rows.map((r) => [r.event_id, toScore(r, r)]));
}

async function canKeep(user: SessionUser, e: EventRow & { scorekeeper_id?: string | null }) {
	if (e.type !== 'game' && e.type !== 'tournament') return false;
	if (await canManageSchedule(user, e.team_id)) return true;
	if ((await guestAccess(user, e)) === 'ref') return true;
	return e.scorekeeper_id === user.id;
}

async function requireKeeper(user: SessionUser, eventId: string) {
	const e = (await requireEvent(user, eventId)) as EventRow & { scorekeeper_id?: string | null };
	if (!(await canKeep(user, e))) throw forbidden('Only the coach, a ref, or the scorekeeper can keep score');
	return e;
}

async function scoreRow(eventId: string) {
	return get<ScoreRow>('SELECT * FROM game_scores WHERE event_id = ?', eventId);
}

async function ensureScore(eventId: string, userId: string) {
	await run(
		"INSERT INTO game_scores (event_id, us, them, status, updated_by, updated_at) VALUES (?, 0, 0, 'live', ?, ?) ON CONFLICT (event_id) DO NOTHING",
		eventId,
		userId,
		now()
	);
}

export async function gameSheet(user: SessionUser, eventId: string): Promise<GameSheet> {
	const e = (await requireEvent(user, eventId)) as EventRow & { scorekeeper_id?: string | null };
	const s = await scoreRow(eventId);
	const stats = await all<{ id: string; player_id: string | null; first_name: string | null; last_name: string | null; side: 'us' | 'them'; stat: string; points: number; period: string | null; created_at: string }>(
		`SELECT st.*, p.first_name, p.last_name FROM stat_entries st LEFT JOIN players p ON p.id = st.player_id WHERE st.event_id = ? ORDER BY st.created_at`,
		eventId
	);
	const players = await all<{ id: string; first_name: string; last_name: string; jersey: string | null }>(
		`SELECT p.id, p.first_name, p.last_name, r.jersey FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ?
		 ORDER BY NULLIF(regexp_replace(COALESCE(r.jersey, ''), '\\D', '', 'g'), '')::int NULLS LAST, p.first_name`,
		e.team_id
	);
	const keeper = e.scorekeeper_id ? await get<{ id: string; name: string }>('SELECT id, name FROM users WHERE id = ?', e.scorekeeper_id) : null;
	const isStaff = await canManageSchedule(user, e.team_id);
	const helpers = isStaff
		? await all<{ id: string; name: string }>(
				`SELECT DISTINCT u.id, u.name FROM roster r JOIN players p ON p.id = r.player_id JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL
				 WHERE r.team_id = ? ORDER BY u.name`,
				e.team_id
			)
		: [];
	return {
		eventId,
		sport: e.sport,
		score: s ? toScore(s, e) : null,
		canKeep: await canKeep(user, e),
		scorekeeper: keeper ?? null,
		kinds: statKinds(e.sport),
		periods: periods(e.sport),
		players: players.map((p) => ({ id: p.id, firstName: p.first_name, lastName: p.last_name, jersey: p.jersey })),
		stats: stats.map(
			(r): StatEntry => ({
				id: r.id,
				playerId: r.player_id,
				playerName: r.first_name ? `${r.first_name} ${r.last_name ?? ''}`.trim() : null,
				side: r.side,
				stat: r.stat,
				points: Number(r.points),
				period: r.period,
				createdAt: r.created_at
			})
		),
		recap: s?.status === 'final' ? await recap(eventId) : null,
		helpers
	};
}

const int = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) < 1000 ? Number(v) : null);

/** Set the score directly (fixing a mistake, or a game kept on paper), the period, or go final. */
export async function setScore(user: SessionUser, eventId: string, input: { us?: unknown; them?: unknown; period?: unknown; status?: unknown }) {
	const e = await requireKeeper(user, eventId);
	const before = await scoreRow(eventId);
	await ensureScore(eventId, user.id);
	const us = input.us === undefined ? null : int(input.us);
	const them = input.them === undefined ? null : int(input.them);
	if ((input.us !== undefined && us === null) || (input.them !== undefined && them === null)) throw badRequest('Scores must be whole numbers');
	const period = input.period === undefined ? undefined : typeof input.period === 'string' && input.period.trim() ? input.period.trim().slice(0, 20) : null;
	const status = input.status === 'final' ? 'final' : input.status === 'live' ? 'live' : undefined;
	await run(
		`UPDATE game_scores SET us = COALESCE(?, us), them = COALESCE(?, them), period = ${period === undefined ? 'period' : '?'},
		 status = COALESCE(?, status), updated_by = ?, updated_at = ? WHERE event_id = ?`,
		...([us, them, ...(period === undefined ? [] : [period]), status ?? null, user.id, now(), eventId] as (string | number | null)[])
	);
	const after = (await scoreRow(eventId))!;
	if (!before) await notify(await teamAudience(e.team_id), { kind: 'score', title: tl("{0} is playing", [e.team_name]), body: e.opponent ? tl('Follow the live score against {0}.', [e.opponent]) : tl('Follow the live score.'), eventId }, { except: user.id });
	// A new final, or a final corrected afterwards (a league game re-checks agreement with the other team).
	if (after.status === 'final' && (before?.status !== 'final' || Number(before.us) !== Number(after.us) || Number(before.them) !== Number(after.them))) await goFinal(user, e, after);
	return gameSheet(user, eventId);
}

/** Tap a stat. Scoring stats add to the score; the other side's points go in with no player. */
export async function addStat(user: SessionUser, eventId: string, input: { playerId?: unknown; side?: unknown; stat?: unknown; period?: unknown }) {
	const e = await requireKeeper(user, eventId);
	const side = input.side === 'them' ? 'them' : 'us';
	const kind = statKinds(e.sport).find((k) => k.id === input.stat);
	if (!kind) throw badRequest('Unknown stat');
	let playerId: string | null = null;
	if (side === 'us' && typeof input.playerId === 'string' && input.playerId) {
		if (!(await get('SELECT 1 FROM roster WHERE team_id = ? AND player_id = ?', e.team_id, input.playerId))) throw badRequest('That player is not on this team');
		playerId = input.playerId;
	}
	await ensureScore(eventId, user.id);
	const s = (await scoreRow(eventId))!;
	if (s.status === 'final') throw badRequest('This game is final. Reopen it to change the score.');
	const period = typeof input.period === 'string' && input.period.trim() ? input.period.trim().slice(0, 20) : s.period;
	await run(
		'INSERT INTO stat_entries (id, event_id, player_id, side, stat, points, period, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
		id('st'),
		eventId,
		playerId,
		side,
		kind.id,
		kind.points,
		period,
		user.id,
		now()
	);
	if (kind.points) await run(`UPDATE game_scores SET ${side} = ${side} + ?, updated_by = ?, updated_at = ? WHERE event_id = ?`, kind.points, user.id, now(), eventId);
	if (period !== s.period) await run('UPDATE game_scores SET period = ? WHERE event_id = ?', period, eventId);
	return gameSheet(user, eventId);
}

export async function deleteStat(user: SessionUser, statId: string) {
	const st = await get<{ event_id: string; side: 'us' | 'them'; points: number }>('SELECT event_id, side, points FROM stat_entries WHERE id = ?', statId);
	if (!st) throw notFound('Stat not found');
	await requireKeeper(user, st.event_id);
	await run('DELETE FROM stat_entries WHERE id = ?', statId);
	if (st.points) await run(`UPDATE game_scores SET ${st.side} = GREATEST(0, ${st.side} - ?), updated_at = ? WHERE event_id = ?`, st.points, now(), st.event_id);
	return gameSheet(user, st.event_id);
}

/** Coaches hand the scorebook to a parent (or take it back with null). */
export async function setScorekeeper(user: SessionUser, eventId: string, userId: unknown) {
	const e = await requireEvent(user, eventId);
	if (!(await canManageSchedule(user, e.team_id))) throw forbidden('Only coaches and managers choose the scorekeeper');
	const uid = typeof userId === 'string' && userId ? userId : null;
	await run('UPDATE events SET scorekeeper_id = ? WHERE id = ?', uid, eventId);
	if (uid) await notify([uid], { kind: 'score', title: tl("You’re keeping score"), body: e.opponent ? tl('{0} vs. {1}: open the game to start.', [e.team_name, e.opponent]) : tl('{0}: open the game to start.', [e.team_name]), eventId });
	return gameSheet(user, eventId);
}

async function goFinal(user: SessionUser, e: EventRow, s: ScoreRow) {
	// A league game: one team's final is a report, not the official result. It becomes official
	// when both teams report the same score; otherwise the league confirms it. The other team's
	// own scorebook is never touched.
	if (e.match_id) {
		const m = await get<{ home_team_id: string | null; away_team_id: string | null; status: string; division_id: string; format: string; org_id: string; division_name: string }>(
			`SELECT m.home_team_id, m.away_team_id, m.status, m.division_id, d.format, l.org_id, d.name division_name
			 FROM matches m JOIN divisions d ON d.id = m.division_id JOIN leagues l ON l.id = d.league_id WHERE m.id = ?`,
			e.match_id
		);
		if (m && m.status !== 'final' && m.home_team_id && m.away_team_id) {
			const weAreHome = m.home_team_id === e.team_id;
			const [home, away] = weAreHome ? [s.us, s.them] : [s.them, s.us];
			const other = await get<{ us: number; them: number }>(
				"SELECT s.us, s.them FROM events x JOIN game_scores s ON s.event_id = x.id WHERE x.match_id = ? AND x.team_id != ? AND s.status = 'final'",
				e.match_id,
				e.team_id
			);
			const agreed = other && Number(other.us) === Number(s.them) && Number(other.them) === Number(s.us);
			if (agreed && !(m.format === 'single_elim' && home === away)) {
				const winner = home === away ? null : home > away ? m.home_team_id : m.away_team_id;
				const next = await finish(e.match_id, winner, Number(home), Number(away));
				if (next) await putOnSchedules(next, user.id);
			} else {
				const names = new Map((await all<{ id: string; name: string }>('SELECT id, name FROM teams WHERE id IN (?, ?)', m.home_team_id, m.away_team_id)).map((r) => [r.id, r.name]));
				await notify((await all<{ user_id: string }>("SELECT DISTINCT user_id FROM org_roles WHERE org_id = ? AND role IN ('admin','scheduler')", m.org_id)).map((r) => r.user_id), {
					kind: 'league',
					title: other ? tl('{0}: the teams reported different scores', [m.division_name]) : tl('{0}: a score to confirm', [m.division_name]),
					body: tl('{0} reported {1} {2}, {3} {4}. Enter the final on the league page to make it official.', [e.team_name, names.get(m.home_team_id) ?? '', home, names.get(m.away_team_id) ?? '', away]),
					path: `/orgs/${m.org_id}`
				});
			}
		}
	}
	const result = s.us > s.them ? tl('Win') : s.us < s.them ? tl('Loss') : tl('Tie');
	await notify(
		await teamAudience(e.team_id),
		{ kind: 'score', title: tl("Final: {0} {1}, {2} {3}", [e.team_name, s.us, e.opponent ?? tl('Opponent'), s.them]), body: tl('{0}. {1}', [result, ((await recap(e.id)) ?? '').slice(0, 220)]), eventId: e.id },
		{ except: user.id }
	);
}

/** A short write-up: the score, who scored, and the coach's tagged moments. */
export async function recap(eventId: string): Promise<string | null> {
	const e = await get<{ team_name: string; opponent: string | null; sport: string }>(
		'SELECT t.name team_name, e.opponent, t.sport FROM events e JOIN teams t ON t.id = e.team_id WHERE e.id = ?',
		eventId
	);
	const s = await scoreRow(eventId);
	if (!e || !s) return null;
	const kinds = statKinds(e.sport);
	const rows = await all<{ first_name: string; stat: string; n: number }>(
		`SELECT p.first_name, st.stat, COUNT(*)::int n FROM stat_entries st JOIN players p ON p.id = st.player_id
		 WHERE st.event_id = ? AND st.side = 'us' GROUP BY p.first_name, st.stat ORDER BY n DESC, p.first_name`,
		eventId
	);
	const parts: string[] = [`${e.team_name} ${s.us}, ${e.opponent ?? t('Opponent')} ${s.them}.`];
	for (const k of kinds) {
		const who = rows.filter((r) => r.stat === k.id).map((r) => (Number(r.n) > 1 ? `${r.first_name} (${r.n})` : r.first_name));
		if (who.length) parts.push(`${k.label}${who.length > 1 || rows.some((r) => r.stat === k.id && Number(r.n) > 1) ? 's' : ''}: ${who.join(', ')}.`);
	}
	const tags = await all<{ kind: string; label: string | null }>(
		`SELECT m.kind, m.label FROM stream_markers m JOIN streams s ON s.id = m.stream_id WHERE s.event_id = ? AND m.kind != 'moment' AND m.label IS NOT NULL ORDER BY m.at_seconds LIMIT 5`,
		eventId
	);
	if (tags.length) parts.push(`Coach’s notes: ${tags.map((t) => t.label).join('; ')}.`);
	return parts.join(' ');
}

/** Season stats for a team: record, and each player's totals. */
export async function teamStats(user: SessionUser, teamId: string): Promise<TeamStats> {
	await requireTeamAccess(user, teamId);
	const team = (await get<{ sport: string }>('SELECT sport FROM teams WHERE id = ?', teamId))!;
	const finals = await all<{ us: number; them: number }>(
		"SELECT s.us, s.them FROM game_scores s JOIN events e ON e.id = s.event_id WHERE e.team_id = ? AND s.status = 'final'",
		teamId
	);
	const rows = await all<{ player_id: string; stat: string; n: number; pts: number }>(
		`SELECT st.player_id, st.stat, COUNT(*)::int n, SUM(st.points)::int pts FROM stat_entries st JOIN events e ON e.id = st.event_id
		 WHERE e.team_id = ? AND st.side = 'us' AND st.player_id IS NOT NULL GROUP BY st.player_id, st.stat`,
		teamId
	);
	const games = await all<{ player_id: string; n: number }>(
		`SELECT player_id, COUNT(DISTINCT event_id)::int n FROM (
		   SELECT st.player_id, st.event_id FROM stat_entries st JOIN events e ON e.id = st.event_id WHERE e.team_id = ? AND st.player_id IS NOT NULL
		   UNION SELECT a.player_id, a.event_id FROM attendance a JOIN events e ON e.id = a.event_id WHERE e.team_id = ? AND e.type = 'game' AND a.present = 1
		 ) x GROUP BY player_id`,
		teamId,
		teamId
	);
	const roster = await all<{ id: string; first_name: string; last_name: string; jersey: string | null }>(
		'SELECT p.id, p.first_name, p.last_name, r.jersey FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ? ORDER BY p.first_name',
		teamId
	);
	const players = roster
		.map((p) => {
			const mine = rows.filter((r) => r.player_id === p.id);
			return {
				playerId: p.id,
				name: `${p.first_name} ${p.last_name}`,
				jersey: p.jersey,
				games: Number(games.find((g) => g.player_id === p.id)?.n ?? 0),
				points: mine.reduce((n, r) => n + Number(r.pts), 0),
				totals: Object.fromEntries(mine.map((r) => [r.stat, Number(r.n)]))
			};
		})
		.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
	return {
		teamId,
		record: {
			w: finals.filter((f) => Number(f.us) > Number(f.them)).length,
			l: finals.filter((f) => Number(f.us) < Number(f.them)).length,
			t: finals.filter((f) => Number(f.us) === Number(f.them)).length
		},
		kinds: statKinds(team.sport),
		players
	};
}

/** League table from final games: 3 points a win, 1 a tie. */
export async function standings(divisionId: string): Promise<Standing[]> {
	const teams = await all<{ id: string; name: string }>(
		"SELECT t.id, t.name FROM division_teams dt JOIN teams t ON t.id = dt.team_id WHERE dt.division_id = ? AND dt.status = 'accepted'",
		divisionId
	);
	const games = await all<{ home_team_id: string; away_team_id: string; home_score: number; away_score: number }>(
		"SELECT home_team_id, away_team_id, home_score, away_score FROM matches WHERE division_id = ? AND status = 'final' AND home_score IS NOT NULL",
		divisionId
	);
	const table = teams.map((t) => {
		const row: Standing = { teamId: t.id, teamName: t.name, played: 0, w: 0, l: 0, t: 0, pf: 0, pa: 0, diff: 0, pts: 0 };
		for (const g of games) {
			const home = g.home_team_id === t.id;
			if (!home && g.away_team_id !== t.id) continue;
			const f = Number(home ? g.home_score : g.away_score);
			const a = Number(home ? g.away_score : g.home_score);
			row.played++;
			row.pf += f;
			row.pa += a;
			if (f > a) row.w++;
			else if (f < a) row.l++;
			else row.t++;
		}
		row.diff = row.pf - row.pa;
		row.pts = row.w * 3 + row.t;
		return row;
	});
	return table.sort((a, b) => b.pts - a.pts || b.diff - a.diff || b.pf - a.pf || a.teamName.localeCompare(b.teamName));
}


/**
 * A team's past games, newest first: the score from the team's own scorekeeping, or the
 * league's recorded result, and whether there's video to watch.
 */
export async function pastGames(user: SessionUser, teamId: string, limit = 50): Promise<PastGame[]> {
	await requireTeamAccess(user, teamId);
	const rows = await all<{
		id: string; starts_at: string; type: 'game' | 'tournament'; title: string | null; opponent: string | null; home_away: PastGame['homeAway'];
		location_name: string | null; us: number | null; them: number | null; score_status: string | null;
		home_team_id: string | null; home_score: number | null; away_score: number | null; match_status: string | null; videos: number;
	}>(
		`SELECT e.id, e.starts_at, e.type, e.title, e.opponent, e.home_away, e.location_name,
		        s.us, s.them, s.status score_status, m.home_team_id, m.home_score, m.away_score, m.status match_status,
		        (SELECT COUNT(*)::int FROM streams st WHERE st.event_id = e.id) videos
		 FROM events e LEFT JOIN game_scores s ON s.event_id = e.id LEFT JOIN matches m ON m.id = e.match_id
		 WHERE e.team_id = ? AND e.type IN ('game', 'tournament') AND e.status != 'cancelled' AND e.starts_at < ?
		 ORDER BY e.starts_at DESC LIMIT ?`,
		teamId,
		now(),
		limit
	);
	return rows.map((r) => {
		let us = r.us === null ? null : Number(r.us);
		let them = r.them === null ? null : Number(r.them);
		let final = r.score_status === 'final';
		// No scorekeeping on the team side: use the league's result.
		if (us === null && r.match_status === 'final' && r.home_score !== null && r.away_score !== null) {
			const home = r.home_team_id === teamId;
			us = Number(home ? r.home_score : r.away_score);
			them = Number(home ? r.away_score : r.home_score);
			final = true;
		}
		const result = final && us !== null && them !== null ? (us > them ? 'W' : us < them ? 'L' : 'T') : null;
		return {
			eventId: r.id,
			startsAt: r.starts_at,
			type: r.type,
			title: r.title,
			opponent: r.opponent,
			homeAway: r.home_away,
			locationName: r.location_name,
			us,
			them,
			result,
			hasVideo: Number(r.videos) > 0
		};
	});
}
