/**
 * Team chat, parents-only threads, announcement channels and direct messages.
 *
 * Safeguarding (hard rule from the proposal): no adult can privately message
 * a minor. Whenever a direct conversation includes a minor and an adult who
 * is not that minor's guardian, all of the minor's guardians are added to the
 * conversation ("guardian copy"). Under-13 logins cannot message at all.
 */
import { tl, t } from './locale.ts';
import { EventEmitter } from 'node:events';
import { all, get, run, now, id, inList, publish, listen, tx } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { ageOn, canMessage, guardianIdsForPlayer, isSuspended, teamStaffRole, tierForAge, tierOfUserId, visibleTeamIds } from './policy.ts';
import { notify } from './notify.ts';
import { isOps, opsUserIds, opsEmailAddresses } from './staff.ts';
import { sendEmail } from './email.ts';
import { checkMediaToken, mediaToken } from './media.ts';
import type { Attachment, Channel, ChannelInfo, ChannelKind, Contact, Message, MessageReport } from '../types.ts';

interface ChannelRow {
	id: string;
	team_id: string | null;
	org_id?: string | null;
	team_name: string | null;
	kind: ChannelKind;
	name: string;
}

// Live updates: every new message is announced with Postgres NOTIFY, so a
// viewer connected to any app instance receives it.
const bus = new EventEmitter();
bus.setMaxListeners(0);
const PG_CHANNEL = 'tl_chat';
let listening: Promise<void> | null = null;

function ensureListening() {
	listening ??= listen(PG_CHANNEL, (payload) => {
		const { channelId, seq } = JSON.parse(payload) as { channelId: string; seq: number };
		if (!bus.listenerCount(channelId)) return;
		void loadMessage(seq)
			.then((m) => m && bus.emit(channelId, m))
			.catch((err) => console.error('[chat] live update failed', err));
	}).catch((err) => {
		listening = null;
		throw err;
	});
	return listening;
}

export async function subscribe(channelId: string, fn: (m: Message) => void) {
	await ensureListening();
	bus.on(channelId, fn);
	return () => void bus.off(channelId, fn);
}

interface MessageRow {
	id: string;
	seq: number;
	channel_id: string;
	sender_id: string | null;
	sender_name: string | null;
	body: string;
	system: number;
	created_at: string;
	deleted_at?: string | null;
}

const toMessage = (m: MessageRow): Message => ({
	id: m.id,
	seq: m.seq,
	channelId: m.channel_id,
	senderId: m.sender_id,
	senderName: m.sender_name,
	body: m.deleted_at ? '' : m.body,
	system: !!m.system,
	createdAt: m.created_at,
	...(m.deleted_at ? { deleted: true } : {})
});

async function loadMessage(seq: number) {
	const m = await get<MessageRow>(
		'SELECT m.*, u.name sender_name FROM messages m LEFT JOIN users u ON u.id = m.sender_id WHERE m.seq = ?',
		seq
	);
	return m ? (await withAttachments([toMessage(m)]))[0] : null;
}

// ---------- Attachments ----------

interface AttachmentRow {
	id: string;
	message_id: string;
	kind: 'photo' | 'file';
	name: string;
	type: string;
	size: number;
	created_at: string;
}

const attachmentUrl = (id: string) => `/api/v1/attachments/${id}?t=${mediaToken(`att:${id}`, 24 * 3600)}`;
const toAttachment = (a: AttachmentRow): Attachment => ({ id: a.id, kind: a.kind, name: a.name, type: a.type, size: Number(a.size), url: attachmentUrl(a.id) });

/** Adds each message's photos and documents (none for removed messages). */
async function withAttachments(list: Message[]): Promise<Message[]> {
	const ids = list.filter((m) => !m.deleted && !m.system).map((m) => m.id);
	if (!ids.length) return list;
	const rows = await all<AttachmentRow>(
		`SELECT id, message_id, kind, name, type, size, created_at FROM message_attachments WHERE message_id IN (${inList(ids)}) ORDER BY created_at, id`,
		...ids
	);
	if (!rows.length) return list;
	return list.map((m) => {
		const mine = rows.filter((r) => r.message_id === m.id);
		return mine.length ? { ...m, attachments: mine.map(toAttachment) } : m;
	});
}

const PHOTO_MAX = 6 * 1024 * 1024;
const FILE_MAX = 10 * 1024 * 1024;
const TOTAL_MAX = 15 * 1024 * 1024;
/** Documents people can send, by extension. Served as downloads, never shown inline. */
const FILE_TYPES: Record<string, string> = {
	pdf: 'application/pdf',
	doc: 'application/msword',
	docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	xls: 'application/vnd.ms-excel',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	ppt: 'application/vnd.ms-powerpoint',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	pages: 'application/vnd.apple.pages',
	numbers: 'application/vnd.apple.numbers',
	key: 'application/vnd.apple.keynote',
	txt: 'text/plain',
	csv: 'text/csv',
	rtf: 'application/rtf',
	zip: 'application/zip'
};
/** Largest request body a message can have: the attachments as base64 plus the text. */
export const MESSAGE_MAX_BODY = Math.ceil((TOTAL_MAX * 4) / 3) + 64 * 1024;

function photoType(b: Buffer) {
	if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
	if (b.subarray(0, 4).toString('hex') === '89504e47') return 'image/png';
	if (b.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
	if (b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
	return null;
}

interface NewAttachment {
	kind: 'photo' | 'file';
	name: string;
	type: string;
	bytes: Buffer;
}

/** Checks what the app sent: [{ name, data (base64) }]. Photos are recognised from their bytes. */
function parseAttachments(input: unknown): NewAttachment[] {
	if (input === undefined || input === null) return [];
	if (!Array.isArray(input)) throw badRequest('attachments must be a list');
	if (input.length > 10) throw badRequest('You can send up to 10 files at a time');
	let total = 0;
	return input.map((a) => {
		if (typeof a !== 'object' || !a || typeof (a as { data?: unknown }).data !== 'string') throw badRequest('Each attachment needs its data');
		const raw = (a as { data: string }).data.replace(/^data:[^;,]*;base64,/, '');
		const bytes = Buffer.from(raw, 'base64');
		if (!bytes.length) throw badRequest('That file is empty');
		total += bytes.length;
		if (total > TOTAL_MAX) throw badRequest('Those files are too large to send together');
		let name = String((a as { name?: unknown }).name ?? '').replace(/[\\/\x00-\x1f]/g, '').trim().slice(0, 120);
		const photo = photoType(bytes);
		if (photo) {
			if (bytes.length > PHOTO_MAX) throw badRequest('That photo is too large');
			return { kind: 'photo' as const, name: name || 'photo', type: photo, bytes };
		}
		const ext = name.split('.').pop()?.toLowerCase() ?? '';
		if (!name.includes('.') || !FILE_TYPES[ext]) throw badRequest('You can send photos, PDFs and Office, Pages, text or zip files');
		if (bytes.length > FILE_MAX) throw badRequest('That file is too large (10 MB at most)');
		if (!name) name = 'file';
		return { kind: 'file' as const, name, type: FILE_TYPES[ext], bytes };
	});
}

/** The bytes behind an attachment URL. */
export async function attachmentBytes(attachmentId: string, token: string | null) {
	if (!checkMediaToken(`att:${attachmentId}`, token)) return null;
	const row = await get<{ kind: string; name: string; type: string; data: string; deleted_at: string | null }>(
		'SELECT a.kind, a.name, a.type, a.data, m.deleted_at FROM message_attachments a JOIN messages m ON m.id = a.message_id WHERE a.id = ?',
		attachmentId
	);
	if (!row || row.deleted_at) return null;
	return { kind: row.kind, name: row.name, type: row.type, bytes: Buffer.from(row.data, 'base64') };
}

/** What a message with no text shows in previews and notifications. */
async function attachmentSummary(messageId: string) {
	const rows = await all<{ kind: string; name: string }>('SELECT kind, name FROM message_attachments WHERE message_id = ? ORDER BY created_at, id', messageId);
	if (!rows.length) return '';
	if (rows.every((r) => r.kind === 'photo')) return rows.length === 1 ? t('📷 Photo') : t('📷 {0} photos', [rows.length]);
	return rows.length === 1 ? `📎 ${rows[0].name}` : t('📎 {0} files', [rows.length]);
}

/** Members of a team channel come from the roster, so they're always current. */
async function teamChannelMembers(teamId: string, kind: ChannelKind): Promise<string[]> {
	const staff = await all<{ id: string }>('SELECT user_id id FROM team_staff WHERE team_id = ?', teamId);
	const guardians = await all<{ id: string }>(
		`SELECT DISTINCT u.id FROM roster r JOIN players p ON p.id = r.player_id
		 JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE r.team_id = ?`,
		teamId
	);
	const playerLogins = (await all<{ id: string; birthdate: string }>(
		`SELECT u.id, p.birthdate FROM roster r JOIN players p ON p.id = r.player_id JOIN users u ON u.player_id = p.id
		 WHERE r.team_id = ?`,
		teamId
	)).filter((u) => {
		const tier = tierForAge(ageOn(u.birthdate));
		return kind === 'parents' ? tier === 'adult' : tier !== 'child';
	});
	return [...new Set([...staff, ...guardians, ...playerLogins].map((r) => r.id))];
}

/** An organization's coaches' channel: its staff, plus coaches and managers of teams accepted into its leagues. */
async function orgChannelMembers(orgId: string): Promise<string[]> {
	return (await all<{ id: string }>(
		`SELECT user_id id FROM org_roles WHERE org_id = ?
		 UNION SELECT ts.user_id FROM team_staff ts JOIN division_teams dt ON dt.team_id = ts.team_id AND dt.status = 'accepted'
		   JOIN divisions d ON d.id = dt.division_id JOIN leagues l ON l.id = d.league_id WHERE l.org_id = ?`,
		orgId,
		orgId
	)).map((r) => r.id);
}

/** Does this conversation include anyone under 18 with their own login? */
async function hasMinor(memberIds: string[]) {
	if (!memberIds.length) return false;
	const cutoff = new Date(new Date().setFullYear(new Date().getFullYear() - 18)).toISOString().slice(0, 10);
	return !!(await get(
		`SELECT 1 FROM users u JOIN players p ON p.id = u.player_id WHERE u.id IN (${inList(memberIds)}) AND p.birthdate > ? LIMIT 1`,
		...memberIds,
		cutoff
	));
}

export async function channelMemberIds(c: Pick<ChannelRow, 'id' | 'kind' | 'team_id' | 'org_id'>): Promise<string[]> {
	if (c.kind === 'org' && c.org_id) return orgChannelMembers(c.org_id);
	if (c.kind === 'direct' || !c.team_id) {
		return (await all<{ user_id: string }>('SELECT user_id FROM channel_members WHERE channel_id = ?', c.id)).map((r) => r.user_id);
	}
	return teamChannelMembers(c.team_id, c.kind);
}

async function channelRow(channelId: string) {
	return get<ChannelRow>(
		`SELECT c.id, c.team_id, c.org_id, COALESCE(t.name, o.name) team_name, c.kind, c.name FROM channels c
		 LEFT JOIN teams t ON t.id = c.team_id LEFT JOIN organizations o ON o.id = c.org_id WHERE c.id = ?`,
		channelId
	);
}

async function requireChannel(user: SessionUser, channelId: string) {
	const c = typeof channelId === 'string' ? await channelRow(channelId) : undefined;
	if (!c || !(await channelMemberIds(c)).includes(user.id)) throw notFound('Conversation not found');
	return c;
}

async function canPost(user: SessionUser, c: ChannelRow) {
	if (!canMessage(user)) return false;
	if (c.kind === 'announcements') return !!c.team_id && !!(await teamStaffRole(user.id, c.team_id));
	return true;
}

async function toChannel(user: SessionUser, c: ChannelRow): Promise<Channel> {
	const last = await get<{ id: string; body: string; sender_name: string | null; created_at: string }>(
		`SELECT m.id, m.body, u.name sender_name, m.created_at FROM messages m LEFT JOIN users u ON u.id = m.sender_id
		 WHERE m.channel_id = ? AND m.deleted_at IS NULL ORDER BY m.seq DESC LIMIT 1`,
		c.id
	);
	const read = await get<{ last_read_seq: number }>('SELECT last_read_seq FROM channel_reads WHERE channel_id = ? AND user_id = ?', c.id, user.id);
	const unread = (await get<{ n: number }>(
		'SELECT COUNT(*) n FROM messages WHERE channel_id = ? AND seq > ? AND (sender_id IS NULL OR sender_id != ?)',
		c.id,
		read?.last_read_seq ?? 0,
		user.id
	))!.n;
	const members =
		c.kind === 'direct'
			? await all<{ id: string; name: string; reason: 'member' | 'guardian_copy' }>(
					'SELECT u.id, u.name, cm.reason FROM channel_members cm JOIN users u ON u.id = cm.user_id WHERE cm.channel_id = ? ORDER BY u.name',
					c.id
				)
			: null;
	const minors = await hasMinor(await channelMemberIds(c));
	const copied = members?.filter((m) => m.reason === 'guardian_copy').map((m) => m.name.split(' ')[0]) ?? [];
	const notice = copied.length
		? t(copied.length === 1 ? "{0} is included because a player under 18 is in this conversation. Messages can't be deleted." : "{0} are included because a player under 18 is in this conversation. Messages can't be deleted.", [copied.join(', ')])
		: minors
			? t('Players under 18 are in this conversation, so messages can’t be deleted. Report anything that worries you.')
			: c.kind === 'org'
				? t('Everyone coaching in {0}’s leagues, and its staff.', [c.team_name])
				: null;
	return {
		id: c.id,
		teamId: c.team_id,
		teamName: c.team_name,
		kind: c.kind,
		// Built-in room names (Team chat, Parents, Announcements, Coaches) in the reader's language.
		name: c.kind === 'direct' ? directName(user, members!) : t(c.name),
		canPost: await canPost(user, c),
		unread,
		lastMessage: last ? { body: last.body || (await attachmentSummary(last.id)), senderName: last.sender_name, createdAt: last.created_at } : null,
		members,
		notice,
		minors
	};
}

function directName(user: SessionUser, members: { id: string; name: string; reason: string }[]) {
	const others = members.filter((m) => m.id !== user.id && m.reason === 'member').map((m) => m.name.split(' ')[0]);
	return others.length ? others.join(', ') : t('Conversation');
}

export async function listChannels(user: SessionUser): Promise<Channel[]> {
	const teams = await visibleTeamIds(user);
	const teamChannels = teams.length
		? await all<ChannelRow>(
				`SELECT c.id, c.team_id, t.name team_name, c.kind, c.name FROM channels c JOIN teams t ON t.id = c.team_id
				 WHERE c.team_id IN (${inList(teams)}) AND c.kind != 'direct' AND t.archived = 0
				 ORDER BY t.name, CASE c.kind WHEN 'announcements' THEN 0 WHEN 'team' THEN 1 ELSE 2 END`,
				...teams
			)
		: [];
	const direct = await all<ChannelRow>(
		`SELECT c.id, c.team_id, NULL team_name, c.kind, c.name FROM channels c JOIN channel_members cm ON cm.channel_id = c.id
		 WHERE cm.user_id = ? AND c.kind = 'direct'`,
		user.id
	);
	const orgChannels = await all<ChannelRow>(
		`SELECT c.id, c.team_id, c.org_id, o.name team_name, c.kind, c.name FROM channels c JOIN organizations o ON o.id = c.org_id WHERE c.kind = 'org' ORDER BY o.name`
	);
	const visible: ChannelRow[] = [];
	for (const c of [...orgChannels, ...teamChannels, ...direct]) if ((await channelMemberIds(c)).includes(user.id)) visible.push(c);
	const out = await Promise.all(visible.map((c) => toChannel(user, c)));
	// Direct conversations: most recent first, after the team channels.
	return out.sort((a, b) => {
		if ((a.kind === 'direct') !== (b.kind === 'direct')) return a.kind === 'direct' ? 1 : -1;
		if (a.kind === 'direct') return (b.lastMessage?.createdAt ?? '').localeCompare(a.lastMessage?.createdAt ?? '');
		return 0;
	});
}

export async function getChannel(user: SessionUser, channelId: string) {
	return toChannel(user, await requireChannel(user, channelId));
}

// ---------- Info: what's been shared, and who's here ----------

const LINK_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi;
/** Pages in this app, named for the info screen when we can't look up a title. */
const APP_PAGES: Record<string, string> = {
	events: 'Event',
	teams: 'Team',
	payments: 'Payments',
	forms: 'Form',
	discover: 'Find a team',
	today: 'Today',
	u: 'Profile',
	orgs: 'League',
	chat: 'Chat',
	me: 'Me',
	refs: 'Refereeing'
};

/** Links in message text, trimmed of trailing punctuation. */
export function linksIn(text: string): string[] {
	return [...text.matchAll(LINK_RE)].map((m) => m[0].replace(/[.,!?;:)\]}]+$/, ''));
}

async function linkTitle(url: URL, appHost: string): Promise<{ title: string; path: string | null }> {
	if (url.host !== appHost) return { title: url.host.replace(/^www\./, ''), path: null };
	const path = url.pathname + url.search;
	const [section, key] = url.pathname.split('/').filter(Boolean);
	if (section === 'events' && key) {
		const e = await get<{ title: string | null; type: string; opponent: string | null }>('SELECT title, type, opponent FROM events WHERE id = ?', key);
		if (e) return { title: e.title || (e.opponent ? t('vs {0}', [e.opponent]) : t(e.type.charAt(0).toUpperCase() + e.type.slice(1))), path };
	}
	if (section === 'teams' && key) {
		const team = await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', key);
		if (team) return { title: team.name, path };
	}
	if (section === 'forms' && key) {
		const f = await get<{ title: string }>('SELECT title FROM forms WHERE id = ?', key);
		if (f) return { title: t('Form: {0}', [f.title]), path };
	}
	if (section === 'orgs' && key) {
		const o = await get<{ name: string }>('SELECT name FROM organizations WHERE id = ?', key);
		if (o) return { title: o.name, path };
	}
	return { title: section && APP_PAGES[section] ? t(APP_PAGES[section]) : t('Somos Sports'), path };
}

/** Who someone is in this room: Coach, Player, Ava's family, … */
async function memberRoles(c: ChannelRow, ids: string[]): Promise<Map<string, { label: string; staff: boolean }>> {
	const out = new Map<string, { label: string; staff: boolean }>();
	if (!ids.length) return out;
	if (c.kind === 'direct') {
		for (const m of await all<{ user_id: string; reason: string }>('SELECT user_id, reason FROM channel_members WHERE channel_id = ?', c.id))
			if (m.reason === 'guardian_copy') out.set(m.user_id, { label: t('Copied as a parent or guardian'), staff: false });
	}
	if (c.kind === 'org' && c.org_id) {
		for (const r of await all<{ user_id: string; role: string }>(`SELECT user_id, role FROM org_roles WHERE org_id = ? AND user_id IN (${inList(ids)})`, c.org_id, ...ids))
			if (!out.has(r.user_id)) out.set(r.user_id, { label: t(r.role === 'admin' ? 'League admin' : r.role === 'scheduler' ? 'Scheduler' : 'Ref coordinator'), staff: true });
		for (const r of await all<{ user_id: string; role: string; name: string }>(
			`SELECT ts.user_id, ts.role, t.name FROM team_staff ts JOIN teams t ON t.id = ts.team_id WHERE ts.user_id IN (${inList(ids)}) ORDER BY t.name`,
			...ids
		))
			if (!out.has(r.user_id)) out.set(r.user_id, { label: t(r.role === 'coach' ? 'Coach · {0}' : 'Manager · {0}', [r.name]), staff: true });
		return out;
	}
	const teamId = c.team_id;
	if (teamId) {
		for (const r of await all<{ user_id: string; role: string }>(`SELECT user_id, role FROM team_staff WHERE team_id = ? AND user_id IN (${inList(ids)})`, teamId, ...ids))
			out.set(r.user_id, { label: t(r.role === 'coach' ? 'Coach' : 'Manager'), staff: true });
	}
	for (const r of await all<{ id: string }>(`SELECT id FROM users WHERE player_id IS NOT NULL AND id IN (${inList(ids)})`, ...ids)) if (!out.has(r.id)) out.set(r.id, { label: t('Player'), staff: false });
	const families = await all<{ id: string; kids: string }>(
		teamId
			? `SELECT u.id, string_agg(DISTINCT p.first_name, ' & ') kids FROM users u JOIN players p ON p.household_id = u.household_id
			   JOIN roster r ON r.player_id = p.id AND r.team_id = ? WHERE u.player_id IS NULL AND u.id IN (${inList(ids)}) GROUP BY u.id`
			: `SELECT u.id, string_agg(DISTINCT p.first_name, ' & ') kids FROM users u JOIN players p ON p.household_id = u.household_id
			   WHERE u.player_id IS NULL AND u.id IN (${inList(ids)}) GROUP BY u.id`,
		...(teamId ? [teamId] : []),
		...ids
	);
	for (const f of families) if (!out.has(f.id)) out.set(f.id, { label: t("{0}'s family", [f.kids]), staff: false });
	return out;
}

/** A conversation's info screen: photos, documents and links people shared, then everyone in it. */
export async function channelInfo(user: SessionUser, channelId: string, appOrigin: string): Promise<ChannelInfo> {
	const c = await requireChannel(user, channelId);
	const shared = await all<AttachmentRow & { sender_name: string | null }>(
		`SELECT a.id, a.message_id, a.kind, a.name, a.type, a.size, a.created_at, u.name sender_name FROM message_attachments a
		 JOIN messages m ON m.id = a.message_id LEFT JOIN users u ON u.id = m.sender_id
		 WHERE a.channel_id = ? AND m.deleted_at IS NULL ORDER BY a.created_at DESC, a.id LIMIT 500`,
		c.id
	);
	const item = (a: (typeof shared)[number]) => ({ ...toAttachment(a), messageId: a.message_id, senderName: a.sender_name, createdAt: a.created_at });

	const appHost = new URL(appOrigin).host;
	const texts = await all<{ id: string; body: string; sender_name: string | null; created_at: string }>(
		`SELECT m.id, m.body, u.name sender_name, m.created_at FROM messages m LEFT JOIN users u ON u.id = m.sender_id
		 WHERE m.channel_id = ? AND m.deleted_at IS NULL AND m.system = 0 AND m.body ~* 'https?://' ORDER BY m.seq DESC LIMIT 300`,
		c.id
	);
	const links: ChannelInfo['links'] = [];
	const seen = new Set<string>();
	for (const m of texts) {
		for (const raw of linksIn(m.body)) {
			let url: URL;
			try {
				url = new URL(raw);
			} catch {
				continue;
			}
			if (seen.has(url.href)) continue;
			seen.add(url.href);
			links.push({ url: url.href, ...(await linkTitle(url, appHost)), messageId: m.id, senderName: m.sender_name, createdAt: m.created_at });
		}
	}

	const ids = await channelMemberIds(c);
	const people = ids.length ? await all<{ id: string; name: string }>(`SELECT id, name FROM users WHERE id IN (${inList(ids)}) ORDER BY name`, ...ids) : [];
	const roles = await memberRoles(c, ids);
	const members = people
		// Coaches and staff first, then everyone else by name.
		.sort((a, b) => Number(!!roles.get(b.id)?.staff) - Number(!!roles.get(a.id)?.staff) || a.name.localeCompare(b.name))
		.map((p) => ({ id: p.id, name: p.name, role: roles.get(p.id)?.label ?? '', you: p.id === user.id }));

	return {
		photos: shared.filter((a) => a.kind === 'photo').map(item),
		files: shared.filter((a) => a.kind === 'file').map(item),
		links,
		members
	};
}

/** People this user can start a conversation with: anyone on a shared team who can message. */
export async function contacts(user: SessionUser): Promise<Contact[]> {
	const teams = await visibleTeamIds(user);
	const out = new Map<string, Contact>();
	for (const teamId of teams) {
		const team = (await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId))!;
		for (const s of await all<{ id: string; name: string; role: string }>(
			'SELECT u.id, u.name, s.role FROM team_staff s JOIN users u ON u.id = s.user_id WHERE s.team_id = ?',
			teamId
		))
			out.set(s.id, { id: s.id, name: s.name, relation: t(s.role === 'coach' ? 'Coach · {0}' : 'Manager · {0}', [team.name]), tier: 'adult' });
		for (const g of await all<{ id: string; name: string; kids: string }>(
			`SELECT u.id, u.name, string_agg(p.first_name, ' & ' ORDER BY p.first_name) kids FROM roster r JOIN players p ON p.id = r.player_id
			 JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE r.team_id = ? GROUP BY u.id, u.name`,
			teamId
		))
			if (!out.has(g.id)) out.set(g.id, { id: g.id, name: g.name, relation: t("{0}'s family · {1}", [g.kids, team.name]), tier: 'adult' });
		for (const p of await all<{ id: string; name: string; birthdate: string }>(
			'SELECT u.id, u.name, pl.birthdate FROM roster r JOIN users u ON u.player_id = r.player_id JOIN players pl ON pl.id = r.player_id WHERE r.team_id = ?',
			teamId
		)) {
			const tier = tierForAge(ageOn(p.birthdate));
			if (tier !== 'child' && !out.has(p.id)) out.set(p.id, { id: p.id, name: p.name, relation: t('Player · {0}', [team.name]), tier });
		}
	}
	out.delete(user.id);
	return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The guardians who must be copied on a conversation between these people.
 * For each minor, if any adult in the conversation isn't one of that minor's
 * guardians, every guardian of the minor is required.
 */
export async function requiredGuardianCopies(memberIds: string[]): Promise<string[]> {
	const rows = await all<{ id: string; player_id: string | null; birthdate: string | null }>(
		`SELECT u.id, u.player_id, p.birthdate FROM users u LEFT JOIN players p ON p.id = u.player_id WHERE u.id IN (${inList(memberIds)})`,
		...memberIds
	);
	const people = rows.map((r) => ({ id: r.id, playerId: r.player_id, tier: r.birthdate ? tierForAge(ageOn(r.birthdate)) : 'adult' }));
	const adults = people.filter((p) => p.tier === 'adult');
	const required = new Set<string>();
	for (const minor of people.filter((p) => p.tier !== 'adult' && p.playerId)) {
		const guardians = await guardianIdsForPlayer(minor.playerId!);
		const unrelatedAdult = adults.some((a) => !guardians.includes(a.id));
		if (unrelatedAdult) guardians.forEach((g) => required.add(g));
	}
	return [...required].filter((g) => !memberIds.includes(g));
}

export async function createDirect(user: SessionUser, userIds: string[]) {
	if (isSuspended(user)) throw forbidden('Your account is suspended, so you can’t send messages right now.');
	if (!canMessage(user)) throw forbidden('Messaging is not available on this account');
	if (!Array.isArray(userIds)) throw badRequest('userIds must be a list');
	const targets = [...new Set(userIds)].filter((u) => u !== user.id);
	if (!targets.length) throw badRequest('Choose at least one person');
	if (targets.length > 30) throw badRequest('A conversation can have at most 30 people');
	const allowed = new Set((await contacts(user)).map((c) => c.id));
	for (const t of targets) {
		if (!allowed.has(t)) throw forbidden('You can only message people on your teams');
		if ((await tierOfUserId(t)) === 'child') throw forbidden('Players under 13 cannot receive messages');
	}
	const members = [user.id, ...targets];
	const copies = await requiredGuardianCopies(members);
	const finalSet = [...members, ...copies].sort();

	// Reuse an existing conversation with exactly these people.
	const candidates = await all<{ channel_id: string; ids: string }>(
		`SELECT cm.channel_id, string_agg(cm.user_id, ',') ids FROM channel_members cm JOIN channels c ON c.id = cm.channel_id
		 WHERE c.kind = 'direct' AND cm.channel_id IN (SELECT channel_id FROM channel_members WHERE user_id = ?) GROUP BY cm.channel_id`,
		user.id
	);
	const existing = candidates.find((c) => c.ids.split(',').sort().join(',') === finalSet.join(','));
	if (existing) return getChannel(user, existing.channel_id);

	const channelId = id('chn');
	await tx(async () => {
		await run("INSERT INTO channels (id, kind, name, created_by, created_at) VALUES (?, 'direct', '', ?, ?)", channelId, user.id, now());
		for (const m of members) await run("INSERT INTO channel_members (channel_id, user_id, reason) VALUES (?, ?, 'member')", channelId, m);
		for (const g of copies) await run("INSERT INTO channel_members (channel_id, user_id, reason) VALUES (?, ?, 'guardian_copy')", channelId, g);
	});
	if (copies.length) {
		const names = (await all<{ name: string }>(`SELECT name FROM users WHERE id IN (${inList(copies)}) ORDER BY name`, ...copies)).map((r) => r.name);
		await insertMessage(channelId, null, t(names.length === 1 ? '{0} is copied on this conversation because it includes a player under 18.' : '{0} are copied on this conversation because it includes a player under 18.', [names.join(' & ')]), true);
	}
	return getChannel(user, channelId);
}

async function insertMessage(channelId: string, senderId: string | null, body: string, system = false, files: NewAttachment[] = []): Promise<Message> {
	const mid = id('msg');
	const ts = now();
	const rows: AttachmentRow[] = files.map((f) => ({ id: id('att'), message_id: mid, kind: f.kind, name: f.name, type: f.type, size: f.bytes.length, created_at: ts }));
	const res = await tx(async () => {
		const r = (await get<{ seq: number }>(
			'INSERT INTO messages (id, channel_id, sender_id, body, system, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING seq',
			mid,
			channelId,
			senderId,
			body,
			system ? 1 : 0,
			ts
		))!;
		for (const [i, a] of rows.entries())
			await run(
				'INSERT INTO message_attachments (id, message_id, channel_id, kind, name, type, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
				a.id,
				mid,
				channelId,
				a.kind,
				a.name,
				a.type,
				a.size,
				files[i].bytes.toString('base64'),
				ts
			);
		return r;
	});
	const senderName = senderId ? (await get<{ name: string }>('SELECT name FROM users WHERE id = ?', senderId))!.name : null;
	const msg: Message = {
		id: mid,
		seq: Number(res.seq),
		channelId,
		senderId,
		senderName,
		body,
		system,
		createdAt: ts,
		...(rows.length ? { attachments: rows.map(toAttachment) } : {})
	};
	await publish(PG_CHANNEL, JSON.stringify({ channelId, seq: msg.seq }));
	return msg;
}

/** Is this person one of that player-login's guardians? */
async function guardianOfUser(user: SessionUser, playerUserId: string) {
	const p = await get<{ player_id: string | null }>('SELECT player_id FROM users WHERE id = ?', playerUserId);
	return !!p?.player_id && (await guardianIdsForPlayer(p.player_id)).includes(user.id);
}

/** A note from staff posted in a team room they may not be a member of (a club director's form reminder). */
export async function postStaffNotice(channelId: string, byName: string, body: string) {
	await insertMessage(channelId, null, `${byName}: ${body}`, true);
}

export async function postSystemMessage(teamId: string, body: string) {
	const c = await get<{ id: string }>("SELECT id FROM channels WHERE team_id = ? AND kind = 'team'", teamId);
	if (c) await insertMessage(c.id, null, body, true);
}

export async function sendMessage(user: SessionUser, channelId: string, body: string, attachments?: unknown): Promise<Message> {
	const c = await requireChannel(user, channelId);
	if (isSuspended(user)) throw forbidden('Your account is suspended, so you can’t send messages right now.');
	if (!(await canPost(user, c)))
		throw forbidden(c.kind === 'announcements' ? 'Only coaches and managers can post announcements' : 'Messaging is not available on this account');
	const text = typeof body === 'string' ? body.trim() : '';
	const files = parseAttachments(attachments);
	if (!text && !files.length) throw badRequest('Message is empty');
	if (text.length > 4000) throw badRequest('Message is too long');

	if (c.kind === 'direct') {
		// People change teams: an adult may keep writing to a player under 18 only while they still
		// share a team (a coach taken off the team can't keep messaging its teens). Guardians always can.
		const members = (await channelMemberIds(c)).filter((u) => u !== user.id);
		const reachable = new Set((await contacts(user)).map((x) => x.id));
		for (const m of members) {
			const tier = await tierOfUserId(m);
			if ((tier === 'teen' || tier === 'child') && !reachable.has(m) && !(await guardianOfUser(user, m)))
				throw forbidden('You’re no longer on a team with everyone here, so this conversation is closed.');
		}
		// Households change: re-check that every minor's guardians are still copied.
		const current = await channelMemberIds(c);
		const missing = await requiredGuardianCopies(current);
		for (const g of missing)
			await run("INSERT INTO channel_members (channel_id, user_id, reason) VALUES (?, ?, 'guardian_copy') ON CONFLICT DO NOTHING", c.id, g);
	}
	const msg = await insertMessage(c.id, user.id, text, false, files);
	await markRead(user, c.id, msg.seq);
	// In each reader's language: the room name and what was attached.
	const label = c.kind === 'direct' ? user.name : tl('{0} · {1} {2}', [user.name, c.team_name ?? '', tl(c.name)]);
	const preview = text
		? text.slice(0, 140)
		: files.every((f) => f.kind === 'photo')
			? files.length === 1 ? tl('📷 Photo') : tl('📷 {0} photos', [files.length])
			: files.length === 1 ? tl('📎 {0}', [files[0].name]) : tl('📎 {0} files', [files.length]);
	await notify(await channelMemberIds(c), { kind: 'chat', title: label, body: preview, channelId: c.id }, { except: user.id });
	return msg;
}

export async function listMessages(user: SessionUser, channelId: string, opts: { after?: number; before?: number; limit?: number } = {}): Promise<Message[]> {
	await requireChannel(user, channelId);
	const limit = Math.max(1, Math.min(opts.limit ?? 50, 200));
	const rows = await all<MessageRow>(
		`SELECT m.*, u.name sender_name FROM messages m LEFT JOIN users u ON u.id = m.sender_id
		 WHERE m.channel_id = ? AND m.seq > ? AND m.seq < ? ORDER BY m.seq ${opts.after ? 'ASC' : 'DESC'} LIMIT ?`,
		channelId,
		opts.after ?? 0,
		opts.before ?? Number.MAX_SAFE_INTEGER,
		limit
	);
	const list = await withAttachments(rows.map(toMessage));
	return opts.after ? list : list.reverse();
}

export async function markRead(user: SessionUser, channelId: string, seq: number) {
	await requireChannel(user, channelId);
	await run(
		`INSERT INTO channel_reads (channel_id, user_id, last_read_seq) VALUES (?, ?, ?)
		 ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_seq = GREATEST(channel_reads.last_read_seq, excluded.last_read_seq)`,
		channelId,
		user.id,
		seq
	);
}

export async function unreadTotal(user: SessionUser) {
	return (await listChannels(user)).reduce((n, c) => n + c.unread, 0);
}

// ---------- Safety: deleting and reporting ----------

/** Senders can remove their own message, except where players under 18 are in the conversation (kept for safety). */
export async function deleteMessage(user: SessionUser, messageId: string) {
	const m = await get<{ channel_id: string; sender_id: string | null; seq: number }>('SELECT channel_id, sender_id, seq FROM messages WHERE id = ?', messageId);
	if (!m) throw notFound('Message not found');
	const c = await requireChannel(user, m.channel_id);
	if (m.sender_id !== user.id) throw forbidden('You can only remove your own messages');
	if (await hasMinor(await channelMemberIds(c))) throw forbidden('Messages can’t be deleted in conversations with players under 18');
	await run('UPDATE messages SET deleted_at = ? WHERE id = ?', now(), messageId);
	await publish(PG_CHANNEL, JSON.stringify({ channelId: c.id, seq: m.seq }));
}

/**
 * Who reviews a report about something `senderId` wrote. Never the sender themself.
 *  - Team rooms: the team's staff, then the club's owners and directors, then the admins of
 *    the leagues the team plays in.
 *  - Organization rooms: its admins.
 *  - Private conversations: guardians of any player in it, and staff of teams both people share.
 * When nobody independent is left (a team's only coach wrote it), Somos Sports staff review it.
 */
async function moderatorsFor(c: ChannelRow, memberIds: string[], senderId: string | null): Promise<{ ids: string[]; escalated: boolean }> {
	const ids = new Set<string>();
	const add = (rows: { user_id: string }[]) => rows.forEach((r) => ids.add(r.user_id));
	if (c.team_id) {
		add(await all<{ user_id: string }>('SELECT user_id FROM team_staff WHERE team_id = ?', c.team_id));
		add(await all<{ user_id: string }>("SELECT r.user_id FROM club_roles r JOIN teams t ON t.club_id = r.club_id WHERE t.id = ? AND r.role IN ('owner','director')", c.team_id));
		ids.delete(senderId ?? '');
		if (!ids.size)
			add(await all<{ user_id: string }>(
				`SELECT DISTINCT o.user_id FROM division_teams dt JOIN divisions d ON d.id = dt.division_id JOIN leagues l ON l.id = d.league_id
				 JOIN org_roles o ON o.org_id = l.org_id AND o.role = 'admin' WHERE dt.team_id = ?`,
				c.team_id
			));
	} else if (c.org_id) {
		add(await all<{ user_id: string }>("SELECT user_id FROM org_roles WHERE org_id = ? AND role = 'admin'", c.org_id));
	} else if (memberIds.length) {
		const players = await all<{ player_id: string }>(`SELECT player_id FROM users WHERE id IN (${inList(memberIds)}) AND player_id IS NOT NULL`, ...memberIds);
		for (const p of players) for (const g of await guardianIdsForPlayer(p.player_id)) ids.add(g);
		// Coaches of a team both people are on (as staff, a guardian of a player, or a player).
		const teamsOf = `SELECT s.team_id FROM team_staff s WHERE s.user_id = ?
			UNION SELECT r.team_id FROM roster r JOIN players p ON p.id = r.player_id JOIN users u ON u.household_id = p.household_id WHERE u.id = ? AND u.player_id IS NULL
			UNION SELECT r.team_id FROM roster r JOIN users u ON u.player_id = r.player_id WHERE u.id = ?`;
		if (memberIds.length === 2) {
			const [a, b] = memberIds;
			add(await all<{ user_id: string }>(
				`SELECT DISTINCT s.user_id FROM team_staff s WHERE s.team_id IN (${teamsOf}) AND s.team_id IN (${teamsOf})`,
				a, a, a, b, b, b
			));
		}
	}
	ids.delete(senderId ?? '');
	for (const m of memberIds) if (m === senderId) ids.delete(m);
	if (ids.size) return { ids: [...ids], escalated: false };
	return { ids: (await opsUserIds()).filter((u) => u !== senderId), escalated: true };
}

export async function reportMessage(user: SessionUser, messageId: string, reason: unknown, category?: unknown) {
	const m = await get<{ channel_id: string; sender_id: string | null }>('SELECT channel_id, sender_id FROM messages WHERE id = ?', messageId);
	if (!m) throw notFound('Message not found');
	const c = await requireChannel(user, m.channel_id);
	const why = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
	if (!why) throw badRequest('Say what’s wrong');
	const cat = ['abuse', 'child_safety', 'fraud', 'spam', 'impersonation', 'other'].includes(String(category)) ? String(category) : 'other';
	await run('INSERT INTO message_reports (id, message_id, reporter_id, reason, category, created_at) VALUES (?, ?, ?, ?, ?, ?)', id('rpt'), messageId, user.id, why, cat, now());
	// Child safety always reaches Somos Sports staff too, whoever else reviews it.
	if (cat === 'child_safety')
		await notify(await opsUserIds(), { kind: 'safety', title: 'Child-safety report on a message', body: why.slice(0, 140), path: '/ops/moderation' });
	const { ids: mods, escalated } = await moderatorsFor(c, await channelMemberIds(c), m.sender_id);
	if (escalated) {
		// Nobody independent of the sender can review it here: Somos Sports staff hear by email too.
		const where = c.kind === 'direct' ? 'a private conversation' : `${c.team_name ?? ''} ${c.name}`.trim();
		for (const to of await opsEmailAddresses())
			await sendEmail({ to, subject: 'Somos Sports: a reported message needs review', text: `A message in ${where} was reported and there is no one else to review it. Open Reported messages in Somos Sports.\n\nReason: ${why}`, html: '' }).catch((err) => console.error('[reports] email failed', err));
		if (!mods.length) console.error('[reports] no reviewer for report on message', messageId, '- set OPS_EMAILS');
	}
	await notify(mods, {
		kind: 'safety',
		title: tl("A message was reported"),
		body: tl("{0} reported a message in {1}: {2}", [user.name.split(' ')[0], c.kind === 'direct' ? tl('a private conversation') : tl('{0} {1}', [c.team_name ?? '', tl(c.name)]), why.slice(0, 100)]),
		path: '/chat/reports'
	});
}

/** Open reports this person reviews (as team staff, organization admin, or a guardian). */
export async function listReports(user: SessionUser): Promise<MessageReport[]> {
	const rows = await all<{ id: string; message_id: string; channel_id: string; body: string; sender_id: string | null; sender_name: string | null; reporter_name: string; reason: string; created_at: string }>(
		`SELECT r.id, r.message_id, m.channel_id, m.body, m.sender_id, s.name sender_name, rp.name reporter_name, r.reason, r.created_at
		 FROM message_reports r JOIN messages m ON m.id = r.message_id LEFT JOIN users s ON s.id = m.sender_id JOIN users rp ON rp.id = r.reporter_id
		 WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 200`
	);
	const out: MessageReport[] = [];
	for (const r of rows) {
		const c = await channelRow(r.channel_id);
		if (!c) continue;
		// Never the person reported, even if they'd otherwise review it. Somos Sports staff see every report.
		if (r.sender_id === user.id) continue;
		if (!isOps(user) && !(await moderatorsFor(c, await channelMemberIds(c), r.sender_id)).ids.includes(user.id)) continue;
		out.push({
			id: r.id,
			messageId: r.message_id,
			channelId: r.channel_id,
			channelName: c.kind === 'direct' ? t('Private conversation') : `${c.team_name} · ${t(c.name)}`,
			body: r.body,
			senderName: r.sender_name,
			reporterName: r.reporter_name,
			reason: r.reason,
			createdAt: r.created_at
		});
	}
	return out;
}

export async function resolveReport(user: SessionUser, reportId: string) {
	if (!(await listReports(user)).some((r) => r.id === reportId)) throw notFound('Report not found');
	await run("UPDATE message_reports SET status = 'resolved', resolved_by = ? WHERE id = ?", user.id, reportId);
}
