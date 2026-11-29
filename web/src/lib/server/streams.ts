/**
 * Game video. From an hour before an event until an hour after it, any parent
 * (or coach) on the team can go live. Everyone on the team can watch live and
 * the recording afterwards. Coaches tag what happened (team-visible); players
 * and their families mark moments only their family sees. Anyone on the team
 * can cut clips to download, and post them to their profile for their family
 * or the public.
 */
import { t as tt } from './locale.ts';
import { tl } from './locale.ts';
import { all, get, run, now, id, inList } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { canManageSchedule, isGuardian, myPlayerIds, requireNotSuspended, teamAccess, userTier } from './policy.ts';
import { notify, teamAudience } from './notify.ts';
import { displayTitle, eventRow, guestAccess, titleText } from './events.ts';
import * as media from './media.ts';
import type { Clip, GameVideo, MarkerKind, Profile, ProfilePost, Stream, StreamMarker } from '../types.ts';

const HOUR = 3600_000;
const clean = (s: unknown, max = 100) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
const TEAM_KINDS: MarkerKind[] = ['score', 'penalty', 'save', 'foul', 'substitution', 'highlight', 'note'];

interface StreamRow {
	id: string;
	event_id: string;
	started_by: string | null;
	starter_name: string | null;
	title: string | null;
	provider: string;
	provider_ref: string | null;
	ingest_url: string | null;
	stream_key: string | null;
	whip_url: string | null;
	live_playback_url: string | null;
	status: Stream['status'];
	started_at: string;
	ended_at: string | null;
	duration_seconds: number | null;
	recording_url: string | null;
	playback_url: string | null;
	archive_ref: string | null;
}

const STREAM_SELECT = 'SELECT s.*, u.name starter_name FROM streams s LEFT JOIN users u ON u.id = s.started_by';

/** Local media paths get a short-lived token so video players can fetch them without a session. */
function playable(url: string | null, scope: string) {
	if (!url) return null;
	if (!url.startsWith('/media/')) return url;
	return `${url}?t=${media.mediaToken(scope)}`;
}

async function eventFor(user: SessionUser, eventId: string) {
	const e = await eventRow(eventId);
	if (!e) throw notFound('Event not found');
	const access = await teamAccess(user, e.team_id);
	const guest = access ? null : await guestAccess(user, e);
	if (!access && !guest) throw notFound('Event not found');
	return { e, access, guest };
}

/** Within an hour of the start or the end, and the event is on. */
function liveWindow(e: { starts_at: string; ends_at: string; status: string }) {
	const t = Date.now();
	if (e.status === 'cancelled') return tt('This event is cancelled.');
	if (t < Date.parse(e.starts_at) - HOUR) return tt('You can go live from an hour before the start.');
	if (t > Date.parse(e.ends_at) + HOUR) return tt('You can go live until an hour after it ends.');
	return null;
}

async function canStream(user: SessionUser, teamId: string) {
	const access = await teamAccess(user, teamId);
	if (access === 'staff' || access === 'club') return true;
	return access === 'family' && isGuardian(user);
}

async function markersFor(user: SessionUser, streamId: string, canSeeTeam: boolean): Promise<StreamMarker[]> {
	const rows = await all<{ id: string; at_seconds: number; kind: MarkerKind; label: string | null; player_id: string | null; first_name: string | null; visibility: 'team' | 'family'; household_id: string | null; created_by: string | null; creator: string | null }>(
		`SELECT m.*, p.first_name, u.name creator FROM stream_markers m LEFT JOIN players p ON p.id = m.player_id LEFT JOIN users u ON u.id = m.created_by
		 WHERE m.stream_id = ? ORDER BY m.at_seconds`,
		streamId
	);
	return rows
		.filter((m) => (m.visibility === 'team' ? canSeeTeam : !!user.householdId && m.household_id === user.householdId))
		.map((m) => ({
			id: m.id,
			atSeconds: Number(m.at_seconds),
			kind: m.kind,
			label: m.label,
			playerId: m.player_id,
			playerName: m.first_name,
			visibility: m.visibility,
			createdBy: m.creator,
			mine: m.created_by === user.id
		}));
}

function clipDto(c: { id: string; stream_id: string; event_id: string; start_seconds: number; end_seconds: number; title: string | null; status: Clip['status']; playback_url: string | null; creator: string | null; created_at: string }): Clip {
	return {
		id: c.id,
		streamId: c.stream_id,
		eventId: c.event_id,
		startSeconds: Number(c.start_seconds),
		endSeconds: Number(c.end_seconds),
		title: c.title,
		status: c.status,
		playbackUrl: c.status === 'ready' ? playable(c.playback_url, `clip:${c.id}`) : null,
		downloadUrl: c.status === 'ready' ? `/api/v1/clips/${c.id}/download` : null,
		createdBy: c.creator,
		createdAt: c.created_at
	};
}

const CLIP_SELECT = 'SELECT c.*, s.event_id, u.name creator FROM clips c JOIN streams s ON s.id = c.stream_id LEFT JOIN users u ON u.id = c.created_by';

async function streamDto(user: SessionUser, s: StreamRow, onTeam: boolean): Promise<Stream> {
	const mine = s.started_by === user.id;
	const clips = await all<Parameters<typeof clipDto>[0]>(`${CLIP_SELECT} WHERE c.stream_id = ? ORDER BY c.start_seconds`, s.id);
	return {
		id: s.id,
		eventId: s.event_id,
		title: s.title,
		startedBy: s.starter_name,
		status: s.status,
		startedAt: s.started_at,
		endedAt: s.ended_at,
		durationSeconds: s.duration_seconds === null ? null : Number(s.duration_seconds),
		playbackUrl: playable(s.status === 'live' ? s.live_playback_url : s.status === 'ready' ? s.playback_url : null, `stream:${s.id}`),
		ingest: mine && s.status === 'live' ? { rtmpUrl: s.ingest_url, streamKey: s.stream_key, whipUrl: s.whip_url } : null,
		mine,
		markers: await markersFor(user, s.id, onTeam),
		clips: clips.map(clipDto)
	};
}

/** Everything video for one event: live streams, recordings, markers, clips. */
export async function gameVideo(user: SessionUser, eventId: string): Promise<GameVideo> {
	const { e, access } = await eventFor(user, eventId);
	const onTeam = !!access;
	const rows = await all<StreamRow>(`${STREAM_SELECT} WHERE s.event_id = ? AND s.status <> 'failed' ORDER BY s.started_at`, eventId);
	const windowReason = liveWindow(e);
	const allowed = await canStream(user, e.team_id);
	const mode = media.mediaMode();
	const mine = new Set(await myPlayerIds(user));
	const roster = onTeam
		? await all<{ id: string; first_name: string }>('SELECT p.id, p.first_name FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ? ORDER BY p.first_name', e.team_id)
		: [];
	return {
		eventId,
		title: displayTitle(e, []),
		teamId: e.team_id,
		sport: e.sport,
		startsAt: e.starts_at,
		endsAt: e.ends_at,
		canGoLive: allowed && !windowReason && !!mode,
		goLiveReason: !allowed ? tt('Parents and coaches on the team can go live.') : windowReason ?? (mode ? null : media.mediaUnavailableReason()),
		canTag: await canManageSchedule(user, e.team_id),
		streamingAvailable: !!mode,
		provider: mode,
		streams: await Promise.all(rows.map((s) => streamDto(user, s, onTeam))),
		players: roster.map((p) => ({ id: p.id, firstName: p.first_name, mine: mine.has(p.id) }))
	};
}

/** Start streaming. `simulate` (local development only) plays a test pattern instead of a camera. */
export async function startStream(user: SessionUser, eventId: string, input: { title?: unknown; simulate?: unknown }) {
	const { e } = await eventFor(user, eventId);
	if (!(await canStream(user, e.team_id))) throw forbidden('Parents and coaches on the team can go live');
	const reason = liveWindow(e);
	if (reason) throw badRequest(reason);
	if (!media.mediaMode()) throw badRequest(media.mediaUnavailableReason());
	const existing = await get<{ id: string }>("SELECT id FROM streams WHERE event_id = ? AND started_by = ? AND status = 'live'", eventId, user.id);
	if (existing) return getStream(user, existing.id);
	const sid = id('str');
	const live = await media.startLive(sid, { simulate: input.simulate === true });
	await run(
		`INSERT INTO streams (id, event_id, started_by, title, provider, provider_ref, ingest_url, stream_key, whip_url, live_playback_url, status, started_at, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, ?)`,
		sid,
		eventId,
		user.id,
		clean(input.title, 80) || null,
		live.provider,
		live.ref,
		live.rtmpUrl,
		live.streamKey,
		live.whipUrl,
		live.livePlaybackUrl,
		now(),
		now()
	);
	await notify(await teamAudience(e.team_id), { kind: 'live', title: tl("{0} is live", [e.team_name]), body: tl("{0} is streaming {1}. Tap to watch.", [user.name, titleText(e, [])]), eventId }, { except: user.id });
	return getStream(user, sid);
}

export async function getStream(user: SessionUser, streamId: string) {
	const s = await get<StreamRow>(`${STREAM_SELECT} WHERE s.id = ?`, streamId);
	if (!s) throw notFound('Stream not found');
	const { access } = await eventFor(user, s.event_id);
	return streamDto(user, s, !!access);
}

/** Stop streaming. The recording is processed in the background (see processStreams). */
export async function endStream(user: SessionUser, streamId: string) {
	const s = await get<StreamRow>(`${STREAM_SELECT} WHERE s.id = ?`, streamId);
	if (!s) throw notFound('Stream not found');
	const { e } = await eventFor(user, s.event_id);
	if (s.started_by !== user.id && !(await canManageSchedule(user, e.team_id))) throw forbidden('Only the person streaming or a coach can end it');
	if (s.status === 'live') await finishLive(s);
	return getStream(user, streamId);
}

async function finishLive(s: StreamRow) {
	await media.endLive(s.provider, s.provider_ref ?? s.id).catch((err) => console.error('endLive', err));
	await run("UPDATE streams SET status = 'processing', ended_at = ? WHERE id = ? AND status = 'live'", now(), s.id);
}

/**
 * Background work, every few seconds: end streams left running long after the
 * event, turn finished recordings into archived video, and cut queued clips.
 */
export async function processStreams() {
	if (!media.mediaMode()) return;
	for (const s of await all<StreamRow & { ends_at: string }>(
		`${STREAM_SELECT.replace('SELECT s.*', 'SELECT s.*, e.ends_at')} JOIN events e ON e.id = s.event_id WHERE s.status = 'live'`
	)) {
		const stale = Date.now() > Date.parse(s.ends_at) + 2 * HOUR;
		const localGone = s.provider === 'local' && !media.localRunning(s.provider_ref ?? s.id);
		if (stale || localGone) await finishLive(s);
	}
	for (const s of await all<StreamRow>(`${STREAM_SELECT} WHERE s.status = 'processing'`)) {
		try {
			const rec = await media.recording(s.provider, s.provider_ref ?? s.id);
			if (!rec) {
				// Nothing ever got published, or Cloudflare gave up.
				if (s.ended_at && Date.now() - Date.parse(s.ended_at) > HOUR)
					await run("UPDATE streams SET status = 'failed', error = 'No recording' WHERE id = ?", s.id);
				continue;
			}
			const e = (await eventRow(s.event_id))!;
			const stored = await media.archive(s.provider, s.provider_ref ?? s.id, rec, `${displayTitle(e, [])} (${s.id})`);
			await run(
				"UPDATE streams SET status = 'ready', duration_seconds = ?, recording_url = ?, playback_url = ?, archive_ref = ? WHERE id = ?",
				rec.durationSeconds,
				s.provider === 'local' ? rec.mp4Url : stored.downloadUrl,
				stored.playbackUrl,
				stored.archiveRef,
				s.id
			);
			await media.cleanupLive(s.provider, s.provider_ref ?? s.id).catch(() => {});
			await notify(await teamAudience(e.team_id), { kind: 'video_ready', title: tl("Game video is ready"), body: tl("{0}: watch, mark moments and make clips.", [titleText(e, [])]), eventId: e.id });
		} catch (err) {
			console.error('processStreams', s.id, err);
		}
	}
	for (const c of await all<{ id: string; stream_id: string; start_seconds: number; end_seconds: number; title: string | null; recording_url: string | null; provider: string }>(
		`SELECT c.*, s.recording_url, s.provider FROM clips c JOIN streams s ON s.id = c.stream_id WHERE c.status = 'pending' AND s.status = 'ready' LIMIT 5`
	)) {
		try {
			if (!c.recording_url) throw new Error('No recording');
			const stored = await media.cutClip(c.provider, c.recording_url, c.id, Number(c.start_seconds), Number(c.end_seconds), c.title ?? `Clip ${c.id}`);
			await run("UPDATE clips SET status = 'ready', file_url = ?, playback_url = ?, archive_ref = ? WHERE id = ?", stored.downloadUrl, stored.playbackUrl, stored.archiveRef, c.id);
		} catch (err) {
			await run("UPDATE clips SET status = 'failed', error = ? WHERE id = ?", String(err).slice(0, 300), c.id);
		}
	}
}

// ---------- Markers ----------

/**
 * Coaches add team-visible tags (score, penalty…). Players and their families
 * add family-only moments, optionally about one of their own players.
 */
export async function addMarker(user: SessionUser, streamId: string, input: { atSeconds?: unknown; kind?: unknown; label?: unknown; playerId?: unknown }) {
	const s = await get<StreamRow>(`${STREAM_SELECT} WHERE s.id = ?`, streamId);
	if (!s) throw notFound('Stream not found');
	const { e, access } = await eventFor(user, s.event_id);
	if (!access) throw forbidden();
	const at = Number(input.atSeconds);
	if (!Number.isFinite(at) || at < 0) throw badRequest('atSeconds must be a time in the video');
	const isCoach = await canManageSchedule(user, e.team_id);
	const kind = (typeof input.kind === 'string' ? input.kind : 'moment') as MarkerKind;
	const team = TEAM_KINDS.includes(kind);
	if (team && !isCoach) throw forbidden('Only coaches tag the game; mark it as your own moment instead');
	if (!team && kind !== 'moment') throw badRequest('Unknown marker kind');
	if (!team && !user.householdId) throw forbidden('Moments are saved for your family');
	const playerId = typeof input.playerId === 'string' && input.playerId ? input.playerId : null;
	if (playerId) {
		const onRoster = await get('SELECT 1 FROM roster WHERE team_id = ? AND player_id = ?', e.team_id, playerId);
		if (!onRoster) throw badRequest('That player isn’t on this team');
		if (!team && !(await myPlayerIds(user)).includes(playerId)) throw forbidden('Moments can only be about your own players');
	}
	await run(
		'INSERT INTO stream_markers (id, stream_id, at_seconds, kind, label, player_id, visibility, household_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
		id('mkr'),
		streamId,
		at,
		kind,
		clean(input.label, 120) || null,
		playerId,
		team ? 'team' : 'family',
		team ? null : user.householdId,
		user.id,
		now()
	);
	return getStream(user, streamId);
}

export async function deleteMarker(user: SessionUser, markerId: string) {
	const m = await get<{ stream_id: string; created_by: string | null; visibility: string; event_id: string; team_id: string }>(
		'SELECT m.*, s.event_id, e.team_id FROM stream_markers m JOIN streams s ON s.id = m.stream_id JOIN events e ON e.id = s.event_id WHERE m.id = ?',
		markerId
	);
	if (!m) throw notFound('Marker not found');
	const coachCanRemove = m.visibility === 'team' && (await canManageSchedule(user, m.team_id));
	if (m.created_by !== user.id && !coachCanRemove) throw forbidden();
	await run('DELETE FROM stream_markers WHERE id = ?', markerId);
	return getStream(user, m.stream_id);
}

// ---------- Clips ----------

export async function createClip(user: SessionUser, streamId: string, input: { startSeconds?: unknown; endSeconds?: unknown; title?: unknown }) {
	const s = await get<StreamRow>(`${STREAM_SELECT} WHERE s.id = ?`, streamId);
	if (!s) throw notFound('Stream not found');
	const { access } = await eventFor(user, s.event_id);
	if (!access) throw forbidden('Only people on the team can make clips');
	if (s.status !== 'ready') throw badRequest('Clips can be made once the recording is ready');
	const start = Number(input.startSeconds);
	const end = Number(input.endSeconds);
	const duration = Number(s.duration_seconds ?? 0);
	if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) throw badRequest('Choose a start and an end');
	if (end - start > 180) throw badRequest('Clips can be up to 3 minutes');
	if (duration && start >= duration) throw badRequest('That’s past the end of the video');
	const cid = id('clp');
	await run(
		'INSERT INTO clips (id, stream_id, start_seconds, end_seconds, title, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
		cid,
		streamId,
		start,
		duration ? Math.min(end, duration) : end,
		clean(input.title, 100) || null,
		user.id,
		now()
	);
	// Cut it now rather than waiting for the next background pass.
	processStreams().catch(() => {});
	return getClip(user, cid);
}

async function clipRow(clipId: string) {
	const c = await get<Parameters<typeof clipDto>[0] & { created_by: string | null; file_url: string | null; team_id: string }>(
		`${CLIP_SELECT.replace('SELECT c.*', 'SELECT c.*, e.team_id')} JOIN events e ON e.id = s.event_id WHERE c.id = ?`,
		clipId
	);
	if (!c) throw notFound('Clip not found');
	return c;
}

/** Clips can be seen by the team, and by anyone a profile post shares them with. */
async function canSeeClip(user: SessionUser | null, c: { id: string; team_id: string; event_id: string }) {
	if (user && (await teamAccess(user, c.team_id))) return true;
	const posts = await all<{ user_id: string; visibility: string; household_id: string | null }>(
		'SELECT p.user_id, p.visibility, u.household_id FROM profile_posts p JOIN users u ON u.id = p.user_id WHERE p.clip_id = ?',
		c.id
	);
	return posts.some((p) => p.visibility === 'public' || (!!user && (p.user_id === user.id || (!!user.householdId && p.household_id === user.householdId))));
}

export async function getClip(user: SessionUser, clipId: string) {
	const c = await clipRow(clipId);
	if (!(await canSeeClip(user, c))) throw notFound('Clip not found');
	return clipDto(c);
}

/** Where to fetch the clip's file (for the download route). */
export async function clipFile(user: SessionUser, clipId: string) {
	const c = await clipRow(clipId);
	if (!(await canSeeClip(user, c))) throw notFound('Clip not found');
	if (c.status !== 'ready' || !c.file_url) throw badRequest('This clip isn’t ready yet');
	return { url: c.file_url, name: `${(c.title ?? 'clip').replace(/[^\w -]+/g, '').trim() || 'clip'}.mp4` };
}

export async function deleteClip(user: SessionUser, clipId: string) {
	const c = await clipRow(clipId);
	if (c.created_by !== user.id && !(await canManageSchedule(user, c.team_id))) throw forbidden();
	await run('DELETE FROM clips WHERE id = ?', clipId);
}

/** May this player app fetch /media/<path>? Checked with the token from a playback URL. */
export async function mediaScopeFor(path: string) {
	const [first, second] = path.split('/');
	if (first === 'clips') return `clip:${second.replace(/\.mp4$/, '')}`;
	const s = await get<{ id: string }>('SELECT id FROM streams WHERE provider_ref = ? OR id = ?', first, first);
	return s ? `stream:${s.id}` : null;
}

// ---------- Profiles and posts ----------

export async function createPost(user: SessionUser, input: { clipId?: unknown; caption?: unknown; visibility?: unknown }) {
	requireNotSuspended(user);
	const clipId = typeof input.clipId === 'string' ? input.clipId : '';
	const c = await clipRow(clipId);
	if (!(await teamAccess(user, c.team_id))) throw forbidden('You can post clips from your own teams');
	if (c.status !== 'ready') throw badRequest('This clip isn’t ready yet');
	const visibility = input.visibility === 'public' ? 'public' : 'family';
	if (visibility === 'public') await mayPostPublicly(user, c.team_id);
	const pid = id('pst');
	await run('INSERT INTO profile_posts (id, user_id, clip_id, caption, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?)', pid, user.id, clipId, clean(input.caption, 300) || null, visibility, now());
	if (visibility === 'public') await tellStaffPublic(user, c.team_id);
	return (await postsWhere(user, 'p.id = ?', [pid]))[0];
}

export async function updatePost(user: SessionUser, postId: string, input: { caption?: unknown; visibility?: unknown }) {
	const p = await get<{ user_id: string; visibility: string; team_id: string }>('SELECT p.user_id, p.visibility, c.team_id FROM profile_posts p JOIN clips c ON c.id = p.clip_id WHERE p.id = ?', postId);
	if (!p || p.user_id !== user.id) throw notFound('Post not found');
	if (input.visibility === 'public' && p.visibility !== 'public') await mayPostPublicly(user, p.team_id);
	if (input.visibility === 'public' || input.visibility === 'family') await run('UPDATE profile_posts SET visibility = ? WHERE id = ?', input.visibility, postId);
	if (input.visibility === 'public' && p.visibility !== 'public') await tellStaffPublic(user, p.team_id);
	if (input.caption !== undefined) await run('UPDATE profile_posts SET caption = ? WHERE id = ?', clean(input.caption, 300) || null, postId);
	return (await postsWhere(user, 'p.id = ?', [postId]))[0];
}

/** The poster takes it down, or the team's coaches do (it's their players on camera). */
export async function deletePost(user: SessionUser, postId: string) {
	const p = await get<{ user_id: string; team_id: string }>('SELECT p.user_id, c.team_id FROM profile_posts p JOIN clips c ON c.id = p.clip_id WHERE p.id = ?', postId);
	if (!p || (p.user_id !== user.id && !(await canManageSchedule(user, p.team_id)))) throw notFound('Post not found');
	await run('DELETE FROM profile_posts WHERE id = ?', postId);
}

/** Public posts show other families' kids: only adults, and only once the team allows it. */
async function mayPostPublicly(user: SessionUser, teamId: string) {
	if (userTier(user) !== 'adult') throw forbidden('Only adults can post publicly. Share it with your family instead.');
	if (!(await get('SELECT 1 FROM teams WHERE id = ? AND public_clips = 1', teamId)))
		throw forbidden('This team keeps its clips to families. A coach can turn on public clips in the team’s settings.');
}

async function tellStaffPublic(user: SessionUser, teamId: string) {
	const team = await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId);
	const staff = (await all<{ user_id: string }>('SELECT user_id FROM team_staff WHERE team_id = ?', teamId)).map((r) => r.user_id);
	await notify(staff, { kind: 'safety', title: tl('{0}: a clip went public', [team?.name ?? '']), body: tl('{0} posted a clip from your team’s video publicly. You can take it down from their profile.', [user.name]), path: `/u/${user.id}` }, { except: user.id });
}

async function postsWhere(viewer: SessionUser | null, where: string, args: string[]): Promise<ProfilePost[]> {
	const rows = await all<{
		id: string; user_id: string; user_name: string; household_id: string | null; caption: string | null; visibility: 'family' | 'public'; created_at: string;
		clip_id: string; stream_id: string; event_id: string; start_seconds: number; end_seconds: number; title: string | null; status: Clip['status']; playback_url: string | null; creator: string | null; clip_created: string;
		e_type: string; e_title: string | null; opponent: string | null; home_away: 'home' | 'away' | 'neutral' | null; sport: string; team_name: string; e_status: 'scheduled' | 'cancelled'; team_id: string;
	}>(
		`SELECT p.id, p.user_id, u.name user_name, u.household_id, p.caption, p.visibility, p.created_at,
		   c.id clip_id, c.stream_id, s.event_id, c.start_seconds, c.end_seconds, c.title, c.status, c.playback_url, cu.name creator, c.created_at clip_created,
		   e.type e_type, e.title e_title, e.opponent, e.home_away, t.sport, t.name team_name, e.status e_status, t.id team_id
		 FROM profile_posts p JOIN users u ON u.id = p.user_id JOIN clips c ON c.id = p.clip_id JOIN streams s ON s.id = c.stream_id
		 JOIN events e ON e.id = s.event_id JOIN teams t ON t.id = e.team_id LEFT JOIN users cu ON cu.id = c.created_by
		 WHERE ${where} ORDER BY p.created_at DESC LIMIT 100`,
		...args
	);
	// Coaches can take down a post made from their team's video.
	const coached = new Set(viewer ? (await all<{ team_id: string }>('SELECT team_id FROM team_staff WHERE user_id = ?', viewer.id)).map((r) => r.team_id) : []);
	return rows
		.filter((r) => r.visibility === 'public' || (!!viewer && (r.user_id === viewer.id || (!!viewer.householdId && r.household_id === viewer.householdId))))
		.map((r) => ({
			id: r.id,
			userId: r.user_id,
			userName: r.user_name,
			caption: r.caption,
			visibility: r.visibility,
			createdAt: r.created_at,
			mine: r.user_id === viewer?.id,
			canRemove: r.user_id === viewer?.id || coached.has(r.team_id),
			eventTitle: displayTitle({ type: r.e_type as never, title: r.e_title, opponent: r.opponent, home_away: r.home_away, sport: r.sport, team_name: r.team_name, status: r.e_status }, []),
			clip: clipDto({ id: r.clip_id, stream_id: r.stream_id, event_id: r.event_id, start_seconds: r.start_seconds, end_seconds: r.end_seconds, title: r.title, status: r.status, playback_url: r.playback_url, creator: r.creator, created_at: r.clip_created })
		}));
}

export async function profile(viewer: SessionUser | null, userId: string): Promise<Profile> {
	const u = await get<{ id: string; name: string; household_id: string | null; household_name: string | null; ref: string | null }>(
		`SELECT u.id, u.name, u.household_id, h.name household_name, rp.user_id ref FROM users u
		 LEFT JOIN households h ON h.id = u.household_id LEFT JOIN referee_profiles rp ON rp.user_id = u.id WHERE u.id = ?`,
		userId
	);
	if (!u) throw notFound('Profile not found');
	const family = !!viewer && (viewer.id === u.id || (!!viewer.householdId && viewer.householdId === u.household_id));
	const posts = await postsWhere(viewer, 'p.user_id = ?', [userId]);
	// Kids' accounts don't get public profile pages.
	const child = await get("SELECT 1 FROM users WHERE id = ? AND player_id IS NOT NULL AND household_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM players p WHERE p.id = users.player_id AND p.birthdate <= ?)", userId, new Date(Date.now() - 18 * 365.25 * 86400_000).toISOString().slice(0, 10));
	if (child && !family) throw notFound('Profile not found');
	return { userId: u.id, name: u.name, householdName: family ? u.household_name : null, isRef: !!u.ref, posts };
}

/** Posts from your family and the public posts of people on your teams, newest first. */
export async function feed(viewer: SessionUser) {
	const teamUsers = await all<{ id: string }>(
		`SELECT DISTINCT u.id FROM users u JOIN players p ON p.household_id = u.household_id JOIN roster r ON r.player_id = p.id
		 WHERE r.team_id IN (SELECT team_id FROM roster WHERE player_id IN (SELECT id FROM players WHERE household_id = ?)
		                     UNION SELECT team_id FROM team_staff WHERE user_id = ?)`,
		viewer.householdId ?? '',
		viewer.id
	);
	const ids = [...new Set([viewer.id, ...teamUsers.map((t) => t.id)])];
	return postsWhere(viewer, `p.user_id IN (${inList(ids)}) OR u.household_id = ?`, [...ids, viewer.householdId ?? '']);
}

// ---------- Somos Sports staff: every live stream, and ending one ----------

export interface OpsStream {
	id: string;
	status: Stream['status'];
	title: string | null;
	eventId: string;
	eventTitle: string;
	teamId: string;
	teamName: string;
	startedById: string | null;
	startedByName: string | null;
	provider: string;
	startedAt: string;
	endedAt: string | null;
	error: string | null;
	/** For staff to watch before ending it (live streams only). */
	playbackUrl: string | null;
}

/** Live now, and what ended in the last day (so staff can see what they or the system just stopped). */
export async function opsStreams(user: SessionUser): Promise<{ live: OpsStream[]; recent: OpsStream[] }> {
	(await import('./staff.ts')).requireStaff(user);
	const rows = await all<StreamRow & { event_title: string; opponent: string | null; team_id: string; team_name: string; error: string | null }>(
		`${STREAM_SELECT.replace('SELECT s.*', 'SELECT s.*, e.title event_title, e.opponent, e.team_id, t.name team_name')}
		 JOIN events e ON e.id = s.event_id JOIN teams t ON t.id = e.team_id
		 WHERE s.status = 'live' OR s.ended_at > ? ORDER BY s.started_at DESC LIMIT 300`,
		new Date(Date.now() - 24 * HOUR).toISOString()
	);
	const out = rows.map((s) => ({
		id: s.id,
		status: s.status,
		title: s.title,
		eventId: s.event_id,
		eventTitle: s.event_title || (s.opponent ? `vs ${s.opponent}` : 'Game'),
		teamId: s.team_id,
		teamName: s.team_name,
		startedById: s.started_by,
		startedByName: s.starter_name,
		provider: s.provider,
		startedAt: s.started_at,
		endedAt: s.ended_at,
		error: s.error,
		playbackUrl: s.status === 'live' ? playable(s.live_playback_url, `stream:${s.id}`) : null
	}));
	return { live: out.filter((s) => s.status === 'live'), recent: out.filter((s) => s.status !== 'live') };
}

/**
 * Staff end a live stream. With `discard`, the recording is thrown away too (nothing inappropriate
 * is kept as game video); otherwise it's processed like any other. The person streaming and the
 * team's coaches are told it was ended by Somos Sports, with the reason.
 */
export async function terminateStream(user: SessionUser, streamId: string, input: { reason?: unknown; discard?: unknown }) {
	const { requireStaff } = await import('./staff.ts');
	requireStaff(user, 'moderate');
	const s = await get<StreamRow & { team_id: string }>(`${STREAM_SELECT.replace('SELECT s.*', 'SELECT s.*, e.team_id')} JOIN events e ON e.id = s.event_id WHERE s.id = ?`, streamId);
	if (!s) throw notFound('Stream not found');
	if (s.status !== 'live') throw badRequest('This stream already ended');
	const reason = clean(input.reason, 500);
	if (!reason) throw badRequest('Say why (the person streaming and the coaches will see it)');
	const discard = input.discard === true;
	await media.endLive(s.provider, s.provider_ref ?? s.id).catch((err) => console.error('endLive', err));
	if (discard) {
		await run("UPDATE streams SET status = 'failed', ended_at = ?, error = ? WHERE id = ? AND status = 'live'", now(), `Ended by Somos Sports: ${reason}`, s.id);
		await media.cleanupLive(s.provider, s.provider_ref ?? s.id).catch(() => {});
	} else {
		await run("UPDATE streams SET status = 'processing', ended_at = ?, error = ? WHERE id = ? AND status = 'live'", now(), `Ended by Somos Sports: ${reason}`, s.id);
	}
	const coaches = (await all<{ user_id: string }>('SELECT user_id FROM team_staff WHERE team_id = ?', s.team_id)).map((r) => r.user_id);
	await notify([...(s.started_by ? [s.started_by] : []), ...coaches], {
		kind: 'safety',
		title: tl('Somos Sports ended a live stream'),
		body: tl('{0}’s stream was ended: {1}', [s.starter_name ?? tl('Someone'), reason]),
		eventId: s.event_id
	});
	await (await import('./audit.ts')).staffAudit(user, 'ops.stream_end', { kind: 'stream', id: s.id, subjectId: s.started_by }, { discard, team: s.team_id });
}
