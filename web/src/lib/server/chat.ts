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
import { ageOn, canMessage, guardianIdsForPlayer, teamStaffRole, tierForAge, tierOfUserId, visibleTeamIds } from './policy.ts';
import { notify } from './notify.ts';
import type { Channel, ChannelKind, Contact, Message, MessageReport } from '../types.ts';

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
	return m ? toMessage(m) : null;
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
	const last = await get<{ body: string; sender_name: string | null; created_at: string }>(
		`SELECT m.body, u.name sender_name, m.created_at FROM messages m LEFT JOIN users u ON u.id = m.sender_id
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
		lastMessage: last ? { body: last.body, senderName: last.sender_name, createdAt: last.created_at } : null,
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
		await insertMessage(channelId, null, `${names.join(' and ')} ${names.length === 1 ? 'is' : 'are'} copied on this conversation because it includes a player under 18.`, true);
	}
	return getChannel(user, channelId);
}

async function insertMessage(channelId: string, senderId: string | null, body: string, system = false): Promise<Message> {
	const mid = id('msg');
	const ts = now();
	const res = (await get<{ seq: number }>(
		'INSERT INTO messages (id, channel_id, sender_id, body, system, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING seq',
		mid,
		channelId,
		senderId,
		body,
		system ? 1 : 0,
		ts
	))!;
	const senderName = senderId ? (await get<{ name: string }>('SELECT name FROM users WHERE id = ?', senderId))!.name : null;
	const msg: Message = { id: mid, seq: res.seq, channelId, senderId, senderName, body, system, createdAt: ts };
	await publish(PG_CHANNEL, JSON.stringify({ channelId, seq: msg.seq }));
	return msg;
}

export async function postSystemMessage(teamId: string, body: string) {
	const c = await get<{ id: string }>("SELECT id FROM channels WHERE team_id = ? AND kind = 'team'", teamId);
	if (c) await insertMessage(c.id, null, body, true);
}

export async function sendMessage(user: SessionUser, channelId: string, body: string): Promise<Message> {
	const c = await requireChannel(user, channelId);
	if (!(await canPost(user, c)))
		throw forbidden(c.kind === 'announcements' ? 'Only coaches and managers can post announcements' : 'Messaging is not available on this account');
	const text = typeof body === 'string' ? body.trim() : '';
	if (!text) throw badRequest('Message is empty');
	if (text.length > 4000) throw badRequest('Message is too long');

	if (c.kind === 'direct') {
		// Households change: re-check that every minor's guardians are still copied.
		const current = await channelMemberIds(c);
		const missing = await requiredGuardianCopies(current);
		for (const g of missing)
			await run("INSERT INTO channel_members (channel_id, user_id, reason) VALUES (?, ?, 'guardian_copy') ON CONFLICT DO NOTHING", c.id, g);
	}
	const msg = await insertMessage(c.id, user.id, text);
	await markRead(user, c.id, msg.seq);
	const label = c.kind === 'direct' ? user.name : `${user.name} · ${c.team_name} ${c.name}`;
	await notify(await channelMemberIds(c), { kind: 'chat', title: label, body: text.slice(0, 140), channelId: c.id }, { except: user.id });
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
	const list = rows.map(toMessage);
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

/** Who reviews a report: the team's staff, the organization's admins, or for a private conversation the guardians of any minor in it. */
async function moderatorsFor(c: ChannelRow, memberIds: string[]) {
	if (c.team_id) return (await all<{ user_id: string }>('SELECT user_id FROM team_staff WHERE team_id = ?', c.team_id)).map((r) => r.user_id);
	if (c.org_id) return (await all<{ user_id: string }>("SELECT user_id FROM org_roles WHERE org_id = ? AND role = 'admin'", c.org_id)).map((r) => r.user_id);
	const guardians = new Set<string>();
	if (!memberIds.length) return [];
	const players = await all<{ player_id: string }>(`SELECT player_id FROM users WHERE id IN (${inList(memberIds)}) AND player_id IS NOT NULL`, ...memberIds);
	for (const p of players) for (const g of await guardianIdsForPlayer(p.player_id)) guardians.add(g);
	return [...guardians];
}

export async function reportMessage(user: SessionUser, messageId: string, reason: unknown) {
	const m = await get<{ channel_id: string; sender_id: string | null }>('SELECT channel_id, sender_id FROM messages WHERE id = ?', messageId);
	if (!m) throw notFound('Message not found');
	const c = await requireChannel(user, m.channel_id);
	const why = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
	if (!why) throw badRequest('Say what’s wrong');
	await run('INSERT INTO message_reports (id, message_id, reporter_id, reason, created_at) VALUES (?, ?, ?, ?, ?)', id('rpt'), messageId, user.id, why, now());
	const mods = (await moderatorsFor(c, await channelMemberIds(c))).filter((u) => u !== m.sender_id);
	await notify(mods, {
		kind: 'safety',
		title: tl("A message was reported"),
		body: tl("{0} reported a message in {1}: {2}", [user.name.split(' ')[0], c.kind === 'direct' ? 'a private conversation' : `${c.team_name} ${c.name}`, why.slice(0, 100)])
	});
}

/** Open reports this person reviews (as team staff, organization admin, or a guardian). */
export async function listReports(user: SessionUser): Promise<MessageReport[]> {
	const rows = await all<{ id: string; message_id: string; channel_id: string; body: string; sender_name: string | null; reporter_name: string; reason: string; created_at: string }>(
		`SELECT r.id, r.message_id, m.channel_id, m.body, s.name sender_name, rp.name reporter_name, r.reason, r.created_at
		 FROM message_reports r JOIN messages m ON m.id = r.message_id LEFT JOIN users s ON s.id = m.sender_id JOIN users rp ON rp.id = r.reporter_id
		 WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 200`
	);
	const out: MessageReport[] = [];
	for (const r of rows) {
		const c = await channelRow(r.channel_id);
		if (!c) continue;
		if (!(await moderatorsFor(c, await channelMemberIds(c))).includes(user.id)) continue;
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
