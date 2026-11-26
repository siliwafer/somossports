/**
 * Recruiting links: a player (13+) or their parent shares a profile with one
 * scout or coach through a private link. They pick what's on it (contact,
 * school, GPA, photo, stats, chosen clips) and see when it's opened. Links
 * expire after 90 days and can be revoked.
 */
import { tl, t } from './locale.ts';
import { randomBytes } from 'node:crypto';
import { all, get, run, now, id, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { ageOn, isGuardian, playerRow, tierForAge, guardianIdsForPlayer } from './policy.ts';
import { photoUrl } from './profiles.ts';
import { mediaToken } from './media.ts';
import { notify } from './notify.ts';
import { sendEmail, shareLinkEmail } from './email.ts';
import { statKinds, sport } from '../sports.ts';
import type { RecruitProfile, ShareLink, ShareableClip } from '../types.ts';

export const SHARE_FIELDS = ['photo', 'school', 'grad', 'gpa', 'email', 'phone', 'instagram', 'stats', 'clips'] as const;

async function requireOwner(user: SessionUser, playerId: string) {
	const p = await playerRow(playerId);
	if (!p) throw notFound('Player not found');
	const self = user.playerId === playerId && tierForAge(ageOn(p.birthdate)) !== 'child';
	const parent = isGuardian(user) && user.householdId === p.household_id;
	if (!self && !parent) throw forbidden('Only the player or their parents can share this');
	return p;
}

interface LinkRow {
	id: string; token: string; player_id: string; scout_id: string | null; recipient_name: string; recipient_org: string | null; recipient_email: string | null;
	include: string; clip_ids: string; note: string | null; views: number; first_viewed_at: string | null; last_viewed_at: string | null;
	expires_at: string; revoked_at: string | null; created_at: string;
}

const parse = (s: string): string[] => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } };

function linkDto(r: LinkRow, origin: string): ShareLink {
	return {
		id: r.id,
		url: `${origin}/r/${r.token}`,
		recipientName: r.recipient_name,
		recipientOrg: r.recipient_org,
		recipientEmail: r.recipient_email,
		include: parse(r.include),
		clipIds: parse(r.clip_ids),
		note: r.note,
		views: r.views,
		firstViewedAt: r.first_viewed_at,
		lastViewedAt: r.last_viewed_at,
		expiresAt: r.expires_at,
		active: !r.revoked_at && r.expires_at > now(),
		createdAt: r.created_at
	};
}

export async function shareLinks(user: SessionUser, playerId: string, origin: string): Promise<ShareLink[]> {
	await requireOwner(user, playerId);
	return (await all<LinkRow>('SELECT * FROM share_links WHERE player_id = ? ORDER BY created_at DESC', playerId)).map((r) => linkDto(r, origin));
}

/** Clips from the player's teams' games, newest first, to choose from. */
export async function shareableClips(user: SessionUser, playerId: string): Promise<ShareableClip[]> {
	await requireOwner(user, playerId);
	const rows = await all<{ id: string; title: string | null; start_seconds: number; end_seconds: number; starts_at: string; opponent: string | null; e_title: string | null; team_name: string; tagged: number }>(
		`SELECT c.id, c.title, c.start_seconds, c.end_seconds, e.starts_at, e.opponent, e.title e_title, t.name team_name,
		   EXISTS (SELECT 1 FROM stream_markers m WHERE m.stream_id = c.stream_id AND m.player_id = ? AND m.at_seconds BETWEEN c.start_seconds - 5 AND c.end_seconds + 5)::int tagged
		 FROM clips c JOIN streams s ON s.id = c.stream_id JOIN events e ON e.id = s.event_id JOIN teams t ON t.id = e.team_id
		 JOIN roster r ON r.team_id = e.team_id AND r.player_id = ?
		 WHERE c.status = 'ready' ORDER BY tagged DESC, e.starts_at DESC LIMIT 40`,
		playerId,
		playerId
	);
	return rows.map((r) => ({
		id: r.id,
		title: r.title ?? (r.opponent ? t('vs. {0}', [r.opponent]) : r.e_title ?? t('Clip')),
		eventLabel: `${r.team_name}${r.opponent ? ` ${t('vs.')} ${r.opponent}` : ''}`,
		date: r.starts_at,
		seconds: Math.round(r.end_seconds - r.start_seconds),
		tagged: !!r.tagged
	}));
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export async function createShareLink(user: SessionUser, playerId: string, body: Record<string, unknown>, origin: string): Promise<ShareLink> {
	const p = await requireOwner(user, playerId);
	let name = str(body.recipientName, 100);
	let org = str(body.recipientOrg, 120);
	let email = str(body.recipientEmail, 200);
	let scoutId: string | null = null;
	if (typeof body.scoutId === 'string') {
		// A scout listed on one of the player's events.
		const s = await get<{ id: string; name: string; organization: string | null; email: string | null }>(
			`SELECT s.id, s.name, s.organization, s.email FROM event_scouts s JOIN events e ON e.id = s.event_id JOIN roster r ON r.team_id = e.team_id AND r.player_id = ? WHERE s.id = ?`,
			playerId,
			body.scoutId
		);
		if (!s) throw notFound('Scout not found');
		scoutId = s.id;
		name ??= s.name;
		org ??= s.organization;
		email ??= s.email;
	}
	if (!name) throw badRequest('Who is it for? Add a name');
	if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('That email doesn’t look right');
	const include = Array.isArray(body.include) ? SHARE_FIELDS.filter((f) => (body.include as unknown[]).includes(f)) : ['school', 'grad', 'stats', 'clips'];
	const allowedClips = new Set((await shareableClips(user, playerId)).map((c) => c.id));
	const clipIds = Array.isArray(body.clipIds) ? [...new Set(body.clipIds.filter((c): c is string => typeof c === 'string' && allowedClips.has(c)))].slice(0, 12) : [];
	const linkId = id('shr');
	const token = randomBytes(18).toString('base64url');
	await run(
		`INSERT INTO share_links (id, token, player_id, scout_id, recipient_name, recipient_org, recipient_email, include, clip_ids, note, expires_at, created_by, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		linkId, token, playerId, scoutId, name, org, email, JSON.stringify(include), JSON.stringify(clipIds), str(body.note, 600),
		new Date(Date.now() + 90 * 86400_000).toISOString(), user.id, now()
	);
	const link = linkDto((await get<LinkRow>('SELECT * FROM share_links WHERE id = ?', linkId))!, origin);
	if (email && body.sendEmail !== false) await sendEmail(shareLinkEmail(email, name, `${p.first_name} ${p.last_name}`, link.url, str(body.note, 600)));
	return link;
}

export async function revokeShareLink(user: SessionUser, linkId: string) {
	const l = await get<{ player_id: string }>('SELECT player_id FROM share_links WHERE id = ?', linkId);
	if (!l) throw notFound('Link not found');
	await requireOwner(user, l.player_id);
	await run('UPDATE share_links SET revoked_at = ? WHERE id = ?', now(), linkId);
}

/** What the recipient sees. Counts the open, and tells the family the first time. */
export async function openShareLink(token: string, opts: { count?: boolean } = {}): Promise<RecruitProfile | null> {
	const l = await get<LinkRow>('SELECT * FROM share_links WHERE token = ?', token);
	if (!l || l.revoked_at || l.expires_at < now()) return null;
	const p = (await playerRow(l.player_id))!;
	const include = new Set(parse(l.include));
	const prof = await get<{ email: string | null; phone: string | null; school: string | null; grad_date: string | null; gpa: number | null; photo_at: string | null; instagram: string | null }>(
		'SELECT email, phone, school, grad_date, gpa, photo_at, instagram FROM player_profiles WHERE player_id = ?',
		l.player_id
	);
	const teams = await all<{ id: string; name: string; sport: string; season: string; jersey: string | null; position: string | null }>(
		'SELECT t.id, t.name, t.sport, t.season, r.jersey, r.position FROM roster r JOIN teams t ON t.id = r.team_id WHERE r.player_id = ? AND t.archived = 0 ORDER BY t.name',
		l.player_id
	);
	const stats = include.has('stats')
		? await Promise.all(
				teams.map(async (t) => {
					const rows = await all<{ stat: string; n: number }>(
						`SELECT se.stat, COUNT(*)::int n FROM stat_entries se JOIN events e ON e.id = se.event_id WHERE e.team_id = ? AND se.player_id = ? AND se.side = 'us' GROUP BY se.stat`,
						t.id,
						l.player_id
					);
					const games = (await get<{ n: number }>(
						`SELECT COUNT(DISTINCT e.id)::int n FROM events e JOIN game_scores s ON s.event_id = e.id WHERE e.team_id = ? AND s.status = 'final'`,
						t.id
					))!.n;
					const kinds = statKinds(t.sport);
					return { teamId: t.id, games, totals: rows.map((r) => ({ label: kinds.find((k) => k.id === r.stat)?.label ?? r.stat, value: r.n })) };
				})
			)
		: [];
	const clipIds = include.has('clips') ? parse(l.clip_ids) : [];
	const clips = clipIds.length
		? await all<{ id: string; title: string | null; playback_url: string | null; opponent: string | null; starts_at: string; team_name: string }>(
				`SELECT c.id, c.title, c.playback_url, e.opponent, e.starts_at, t.name team_name FROM clips c JOIN streams s ON s.id = c.stream_id
				 JOIN events e ON e.id = s.event_id JOIN teams t ON t.id = e.team_id WHERE c.id IN (${inList(clipIds)}) AND c.status = 'ready'`,
				...clipIds
			)
		: [];
	if (opts.count !== false) {
		const first = !l.first_viewed_at;
		await run('UPDATE share_links SET views = views + 1, last_viewed_at = ?, first_viewed_at = COALESCE(first_viewed_at, ?) WHERE id = ?', now(), now(), l.id);
		if (first) {
			const who = [...(await guardianIdsForPlayer(l.player_id)), ...(await all<{ id: string }>('SELECT id FROM users WHERE player_id = ?', l.player_id)).map((r) => r.id)];
			await notify(who, { kind: 'scout', title: tl("{0} opened {1}'s profile", [l.recipient_org ?? l.recipient_name, p.first_name]), body: tl("{0} viewed the profile you shared.", [l.recipient_name]) });
		}
	}
	return {
		firstName: p.first_name,
		lastName: p.last_name,
		recipientName: l.recipient_name,
		note: l.note,
		photoUrl: include.has('photo') ? photoUrl(l.player_id, prof?.photo_at ?? null) : null,
		school: include.has('school') ? prof?.school ?? null : null,
		gradDate: include.has('grad') ? prof?.grad_date ?? null : null,
		gpa: include.has('gpa') && prof?.gpa != null ? Number(prof.gpa) : null,
		email: include.has('email') ? prof?.email ?? null : null,
		phone: include.has('phone') ? prof?.phone ?? null : null,
		instagram: include.has('instagram') ? prof?.instagram ?? null : null,
		teams: teams.map((t) => ({ name: t.name, sport: sport(t.sport).label, season: t.season, jersey: t.jersey, position: t.position, stats: stats.find((s) => s.teamId === t.id) ?? null })).map(({ stats: s, ...t }) => ({ ...t, games: s?.games ?? null, totals: s?.totals ?? [] })),
		clips: clips.map((c) => ({
			id: c.id,
			title: c.title ?? (c.opponent ? t('vs. {0}', [c.opponent]) : t('Highlight')),
			label: `${c.team_name}${c.opponent ? ` ${t('vs.')} ${c.opponent}` : ''}`,
			date: c.starts_at,
			playbackUrl: c.playback_url ? (c.playback_url.startsWith('/media/') ? `${c.playback_url}?t=${mediaToken(`clip:${c.id}`, 24 * 3600)}` : c.playback_url) : null
		})),
		expiresAt: l.expires_at
	};
}

/** Scouts listed at the player's events (past 90 days and upcoming), to share with in one tap. */
export async function playerScouts(user: SessionUser, playerId: string) {
	await requireOwner(user, playerId);
	return all<{ id: string; name: string; organization: string | null; title: string | null; email: string | null; event: string; at: string }>(
		`SELECT s.id, s.name, s.organization, s.title, s.email, COALESCE(e.title, e.opponent, e.type) event, e.starts_at at
		 FROM event_scouts s JOIN events e ON e.id = s.event_id JOIN roster r ON r.team_id = e.team_id AND r.player_id = ?
		 WHERE e.starts_at > ? ORDER BY e.starts_at`,
		playerId,
		new Date(Date.now() - 90 * 86400_000).toISOString()
	);
}
