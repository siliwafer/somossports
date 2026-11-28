/**
 * Calendar sync, the headline MVP feature.
 *
 * Each user creates private feed links (webcal://…/cal/<token>.ics). One tap
 * subscribes Apple Calendar; the same link works in Google Calendar and
 * Outlook. Feeds are filtered by scope: one kid, one team, the whole
 * household, or only "my days". New teams and seasons show up in the same
 * feed automatically because the feed is computed on every fetch.
 */
import { t } from './locale.ts';
import { all, get, run, now, id, secretToken, inList } from './db.ts';
import { loadUser, type SessionUser } from './auth.ts';
import { badRequest, notFound } from './errors.ts';
import { listEvents, type ListScope } from './events.ts';
import { myPlayerIds, visibleTeamIds } from './policy.ts';
import type { CalendarFeed, FeedScope, TeamEvent } from '../types.ts';

interface FeedRow {
	id: string;
	user_id: string;
	token: string;
	name: string;
	scope: FeedScope;
	scope_id: string | null;
	alarm_minutes: number;
	last_fetched_at: string | null;
}

export function feedUrls(origin: string, token: string, name: string) {
	const httpsUrl = `${origin}/cal/${token}.ics`;
	const webcalUrl = httpsUrl.replace(/^https?:\/\//, 'webcal://');
	return {
		httpsUrl,
		webcalUrl,
		googleUrl: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcalUrl)}`,
		outlookUrl: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(httpsUrl)}&name=${encodeURIComponent(name)}`
	};
}

function toFeed(origin: string, f: FeedRow): CalendarFeed {
	return {
		id: f.id,
		name: f.name,
		scope: f.scope,
		scopeId: f.scope_id,
		alarmMinutes: f.alarm_minutes,
		lastFetchedAt: f.last_fetched_at,
		...feedUrls(origin, f.token, f.name)
	};
}

export async function listFeeds(user: SessionUser, origin: string) {
	return (await all<FeedRow>('SELECT * FROM calendar_feeds WHERE user_id = ? ORDER BY created_at', user.id)).map((f) => toFeed(origin, f));
}

async function defaultName(user: SessionUser, scope: FeedScope, scopeId: string | null) {
	if (scope === 'player') return `${(await get<{ first_name: string }>('SELECT first_name FROM players WHERE id = ?', scopeId!))?.first_name ?? t('Player')} – Somos Sports`;
	if (scope === 'team') return `${(await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', scopeId!))?.name ?? t('Team')} – Somos Sports`;
	if (scope === 'mine') return t("{0}'s days – Somos Sports", [user.name.split(' ')[0]]);
	const h = user.householdId ? await get<{ name: string }>('SELECT name FROM households WHERE id = ?', user.householdId) : null;
	return `${h?.name ?? t('Family')} – Somos Sports`;
}

export async function createFeed(
	user: SessionUser,
	origin: string,
	input: { scope: FeedScope; scopeId?: string | null; name?: string; alarmMinutes?: number }
) {
	const scope = input.scope;
	if (!['household', 'player', 'team', 'mine'].includes(scope)) throw badRequest('scope must be household, player, team or mine');
	const scopeId = scope === 'player' || scope === 'team' ? (input.scopeId ?? null) : null;
	if (scope === 'player' && (!scopeId || !(await myPlayerIds(user)).includes(scopeId))) throw badRequest('Choose one of your players');
	if (scope === 'team' && (!scopeId || !(await visibleTeamIds(user)).includes(scopeId))) throw badRequest('Choose one of your teams');
	const alarm = input.alarmMinutes ?? 60;
	if (!(Number.isInteger(alarm) && alarm >= 0 && alarm <= 2880)) throw badRequest('alarmMinutes must be a whole number 0–2880');
	const existing = await get<FeedRow>(
		'SELECT * FROM calendar_feeds WHERE user_id = ? AND scope = ? AND scope_id IS NOT DISTINCT FROM ?',
		user.id,
		scope,
		scopeId
	);
	if (existing) return toFeed(origin, existing);
	if ((await get<{ n: number }>('SELECT COUNT(*) n FROM calendar_feeds WHERE user_id = ?', user.id))!.n >= 50)
		throw badRequest('You have too many calendar links. Delete some first.');
	const fid = id('feed');
	await run(
		'INSERT INTO calendar_feeds (id, user_id, token, name, scope, scope_id, alarm_minutes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
		fid,
		user.id,
		secretToken(24),
		input.name?.trim().slice(0, 100) || (await defaultName(user, scope, scopeId)),
		scope,
		scopeId,
		alarm,
		now()
	);
	return toFeed(origin, (await get<FeedRow>('SELECT * FROM calendar_feeds WHERE id = ?', fid))!);
}

export async function updateFeed(user: SessionUser, origin: string, feedId: string, input: { name?: string; alarmMinutes?: number }) {
	const f = await get<FeedRow>('SELECT * FROM calendar_feeds WHERE id = ? AND user_id = ?', feedId, user.id);
	if (!f) throw notFound('Feed not found');
	if (input.alarmMinutes !== undefined && !(Number.isInteger(input.alarmMinutes) && input.alarmMinutes >= 0 && input.alarmMinutes <= 2880))
		throw badRequest('alarmMinutes must be a whole number 0–2880');
	if (input.name?.trim()) await run('UPDATE calendar_feeds SET name = ? WHERE id = ?', input.name.trim().slice(0, 100), feedId);
	if (input.alarmMinutes !== undefined) await run('UPDATE calendar_feeds SET alarm_minutes = ? WHERE id = ?', input.alarmMinutes, feedId);
	return toFeed(origin, (await get<FeedRow>('SELECT * FROM calendar_feeds WHERE id = ?', feedId))!);
}

/** Stop a link working (e.g. it was shared by mistake) and issue a new one. */
export async function rotateFeed(user: SessionUser, origin: string, feedId: string) {
	const f = await get<FeedRow>('SELECT * FROM calendar_feeds WHERE id = ? AND user_id = ?', feedId, user.id);
	if (!f) throw notFound('Feed not found');
	await run('UPDATE calendar_feeds SET token = ? WHERE id = ?', secretToken(24), feedId);
	return toFeed(origin, (await get<FeedRow>('SELECT * FROM calendar_feeds WHERE id = ?', feedId))!);
}

export async function deleteFeed(user: SessionUser, feedId: string) {
	await run('DELETE FROM calendar_feeds WHERE id = ? AND user_id = ?', feedId, user.id);
}

/** Events for a feed owner and scope, past 60 days to a year ahead (cancelled ones included). */
export async function feedEvents(user: SessionUser, scope: FeedScope, scopeId: string | null) {
	return listEvents(user, {
		scope: scope as ListScope,
		scopeId,
		from: new Date(Date.now() - 60 * 86400_000).toISOString(),
		to: new Date(Date.now() + 365 * 86400_000).toISOString(),
		includeCancelled: true
	});
}

export async function renderFeed(token: string): Promise<{ name: string; ics: string } | null> {
	if (!token || token.length > 100) return null;
	const f = await get<FeedRow>('SELECT * FROM calendar_feeds WHERE token = ?', token);
	if (!f) return null;
	const user = await loadUser(f.user_id);
	if (!user) return null;
	await run('UPDATE calendar_feeds SET last_fetched_at = ? WHERE id = ?', now(), f.id);
	let events: TeamEvent[] = [];
	try {
		events = await feedEvents(user, f.scope, f.scope_id);
	} catch {
		// The kid or team this feed was for is gone: serve an empty calendar rather than an error,
		// so calendar apps don't keep retrying or show a broken subscription.
	}
	const teamIds = [...new Set(events.map((e) => e.teamId))];
	const tz = new Map(
		(await all<{ id: string; timezone: string }>(`SELECT id, timezone FROM teams WHERE id IN (${inList(teamIds)})`, ...teamIds)).map((t) => [t.id, t.timezone])
	);
	return { name: f.name, ics: buildIcs(f.name, events, f.alarm_minutes, tz) };
}

// ---------- iCalendar (RFC 5545) ----------

function esc(text: string) {
	return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Fold lines longer than 75 octets, as RFC 5545 requires. */
function fold(line: string) {
	const bytes = Buffer.from(line, 'utf8');
	if (bytes.length <= 75) return line;
	const parts: string[] = [];
	let current = '';
	let size = 0;
	for (const ch of line) {
		const n = Buffer.byteLength(ch, 'utf8');
		const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
		if (size + n > limit) {
			parts.push(current);
			current = '';
			size = 0;
		}
		current += ch;
		size += n;
	}
	parts.push(current);
	return parts.join('\r\n ');
}

const stamp = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function timeIn(iso: string, tz: string) {
	return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz });
}

export function buildIcs(name: string, events: TeamEvent[], alarmMinutes: number, tzByTeam = new Map<string, string>()) {
	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//Somos Sports//Family Schedule//EN',
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		`X-WR-CALNAME:${esc(name)}`,
		'X-WR-CALDESC:Games\\, practices and events from Somos Sports',
		'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
		'X-PUBLISHED-TTL:PT1H'
	];
	const dtstamp = stamp(new Date().toISOString());
	for (const e of events) {
		const tz = tzByTeam.get(e.teamId) ?? 'America/Los_Angeles';
		const where = [e.locationName, e.address].filter(Boolean).join(', ');
		const desc: string[] = [];
		if (e.status === 'cancelled') desc.push(`CANCELLED${e.cancelReason ? `: ${e.cancelReason}` : ''}`);
		if (e.arriveAt) desc.push(`Arrive ${timeIn(e.arriveAt, tz)} · Starts ${timeIn(e.startsAt, tz)}`);
		else desc.push(`Starts ${timeIn(e.startsAt, tz)}`);
		if (e.notes) desc.push(e.notes);
		if (e.drivers.length) desc.push(`Driving: ${e.drivers.join(', ')}`);
		if (e.mapsUrl) desc.push(`Directions: ${e.mapsUrl}`);
		desc.push(`Team: ${e.teamName}`);

		lines.push(
			'BEGIN:VEVENT',
			`UID:${e.id}@teamledger.app`,
			`DTSTAMP:${dtstamp}`,
			`DTSTART:${stamp(e.startsAt)}`,
			`DTEND:${stamp(e.endsAt)}`,
			`LAST-MODIFIED:${stamp(e.updatedAt)}`,
			`SUMMARY:${esc(e.displayTitle)}`,
			`STATUS:${e.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`,
			`DESCRIPTION:${esc(desc.join('\n'))}`,
			`CATEGORIES:${esc(e.sport)},${e.type.toUpperCase()}`
		);
		if (where) lines.push(`LOCATION:${esc(where)}`);
		if (e.mapsUrl) lines.push(`URL:${e.mapsUrl}`);
		if (e.status !== 'cancelled' && alarmMinutes > 0) {
			// Remind relative to arrival, not kickoff.
			const lead = e.arriveAt ? Math.round((Date.parse(e.startsAt) - Date.parse(e.arriveAt)) / 60000) : 0;
			lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.displayTitle)}`, `TRIGGER:-PT${alarmMinutes + Math.max(0, lead)}M`, 'END:VALARM');
		}
		lines.push('END:VEVENT');
	}
	lines.push('END:VCALENDAR');
	return lines.map(fold).join('\r\n') + '\r\n';
}
