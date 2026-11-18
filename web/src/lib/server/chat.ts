/**
 * Team chat, parents-only threads, announcement channels and direct messages.
 *
 * Safeguarding (hard rule from the proposal): no adult can privately message
 * a minor. Whenever a direct conversation includes a minor and an adult who
 * is not that minor's guardian, all of the minor's guardians are added to the
 * conversation ("guardian copy"). Under-13 logins cannot message at all.
 */
import { EventEmitter } from 'node:events';
import { all, get, run, now, id } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { canMessage, guardianIdsForPlayer, teamStaffRole, tierOfUserId, visibleTeamIds } from './policy.ts';
import { notify } from './notify.ts';
import type { Channel, ChannelKind, Contact, Message } from '../types.ts';

interface ChannelRow {
	id: string;
	team_id: string | null;
	team_name: string | null;
	kind: ChannelKind;
	name: string;
}

const bus = new EventEmitter();
bus.setMaxListeners(0);

export function subscribe(channelId: string, fn: (m: Message) => void) {
	bus.on(channelId, fn);
	return () => bus.off(channelId, fn);
}

/** Members of a team channel come from the roster, so they're always current. */
function teamChannelMembers(teamId: string, kind: ChannelKind): string[] {
	const staff = all<{ id: string }>('SELECT user_id id FROM team_staff WHERE team_id = ?', teamId);
	const guardians = all<{ id: string }>(
		`SELECT DISTINCT u.id FROM roster r JOIN players p ON p.id = r.player_id
		 JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE r.team_id = ?`,
		teamId
	);
	const playerLogins = all<{ id: string; birthdate: string }>(
		`SELECT u.id, p.birthdate FROM roster r JOIN players p ON p.id = r.player_id JOIN users u ON u.player_id = p.id
		 WHERE r.team_id = ?`,
		teamId
	).filter((u) => {
		const tier = tierOfUserId(u.id);
		return kind === 'parents' ? tier === 'adult' : tier !== 'child';
	});
	return [...new Set([...staff, ...guardians, ...playerLogins].map((r) => r.id))];
}

export function channelMemberIds(c: Pick<ChannelRow, 'id' | 'kind' | 'team_id'>): string[] {
	if (c.kind === 'direct' || !c.team_id) {
		return all<{ user_id: string }>('SELECT user_id FROM channel_members WHERE channel_id = ?', c.id).map((r) => r.user_id);
	}
	return teamChannelMembers(c.team_id, c.kind);
}

function channelRow(channelId: string) {
	return get<ChannelRow>(
		'SELECT c.id, c.team_id, t.name team_name, c.kind, c.name FROM channels c LEFT JOIN teams t ON t.id = c.team_id WHERE c.id = ?',
		channelId
	);
}

function requireChannel(user: SessionUser, channelId: string) {
	const c = channelRow(channelId);
	if (!c || !channelMemberIds(c).includes(user.id)) throw notFound('Conversation not found');
	return c;
}

function canPost(user: SessionUser, c: ChannelRow) {
	if (!canMessage(user)) return false;
	if (c.kind === 'announcements') return !!c.team_id && !!teamStaffRole(user.id, c.team_id);
	return true;
}

function toChannel(user: SessionUser, c: ChannelRow): Channel {
	const last = get<{ body: string; sender_name: string | null; created_at: string }>(
		`SELECT m.body, u.name sender_name, m.created_at FROM messages m LEFT JOIN users u ON u.id = m.sender_id
		 WHERE m.channel_id = ? ORDER BY m.seq DESC LIMIT 1`,
		c.id
	);
	const read = get<{ last_read_seq: number }>('SELECT last_read_seq FROM channel_reads WHERE channel_id = ? AND user_id = ?', c.id, user.id);
	const unread = get<{ n: number }>(
		'SELECT COUNT(*) n FROM messages WHERE channel_id = ? AND seq > ? AND (sender_id IS NULL OR sender_id != ?)',
		c.id,
		read?.last_read_seq ?? 0,
		user.id
	)!.n;
	const members =
		c.kind === 'direct'
			? all<{ id: string; name: string; reason: 'member' | 'guardian_copy' }>(
					'SELECT u.id, u.name, cm.reason FROM channel_members cm JOIN users u ON u.id = cm.user_id WHERE cm.channel_id = ? ORDER BY u.name',
					c.id
				)
			: null;
	return {
		id: c.id,
		teamId: c.team_id,
		teamName: c.team_name,
		kind: c.kind,
		name: c.kind === 'direct' ? directName(user, members!) : c.name,
		canPost: canPost(user, c),
		unread,
		lastMessage: last ? { body: last.body, senderName: last.sender_name, createdAt: last.created_at } : null,
		members
	};
}

function directName(user: SessionUser, members: { id: string; name: string; reason: string }[]) {
	const others = members.filter((m) => m.id !== user.id && m.reason === 'member').map((m) => m.name.split(' ')[0]);
	return others.length ? others.join(', ') : 'Conversation';
}

export function listChannels(user: SessionUser): Channel[] {
	const teams = visibleTeamIds(user);
	const teamChannels = teams.length
		? all<ChannelRow>(
				`SELECT c.id, c.team_id, t.name team_name, c.kind, c.name FROM channels c JOIN teams t ON t.id = c.team_id
				 WHERE c.team_id IN (${teams.map(() => '?').join(',')}) AND c.kind != 'direct' AND t.archived = 0
				 ORDER BY t.name, CASE c.kind WHEN 'announcements' THEN 0 WHEN 'team' THEN 1 ELSE 2 END`,
				...teams
			)
		: [];
	const direct = all<ChannelRow>(
		`SELECT c.id, c.team_id, NULL team_name, c.kind, c.name FROM channels c JOIN channel_members cm ON cm.channel_id = c.id
		 WHERE cm.user_id = ? AND c.kind = 'direct'`,
		user.id
	);
	const out = [...teamChannels, ...direct].filter((c) => channelMemberIds(c).includes(user.id)).map((c) => toChannel(user, c));
	// Direct conversations: most recent first, after the team channels.
	return out.sort((a, b) => {
		if ((a.kind === 'direct') !== (b.kind === 'direct')) return a.kind === 'direct' ? 1 : -1;
		if (a.kind === 'direct') return (b.lastMessage?.createdAt ?? '').localeCompare(a.lastMessage?.createdAt ?? '');
		return 0;
	});
}

export function getChannel(user: SessionUser, channelId: string) {
	return toChannel(user, requireChannel(user, channelId));
}

/** People this user can start a conversation with: anyone on a shared team who can message. */
export function contacts(user: SessionUser): Contact[] {
	const teams = visibleTeamIds(user);
	const out = new Map<string, Contact>();
	for (const teamId of teams) {
		const team = get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId)!;
		for (const s of all<{ id: string; name: string; role: string }>(
			'SELECT u.id, u.name, s.role FROM team_staff s JOIN users u ON u.id = s.user_id WHERE s.team_id = ?',
			teamId
		))
			out.set(s.id, { id: s.id, name: s.name, relation: `${s.role === 'coach' ? 'Coach' : 'Manager'} · ${team.name}`, tier: 'adult' });
		for (const g of all<{ id: string; name: string; kids: string }>(
			`SELECT u.id, u.name, GROUP_CONCAT(p.first_name, ' & ') kids FROM roster r JOIN players p ON p.id = r.player_id
			 JOIN users u ON u.household_id = p.household_id AND u.player_id IS NULL WHERE r.team_id = ? GROUP BY u.id`,
			teamId
		))
			if (!out.has(g.id)) out.set(g.id, { id: g.id, name: g.name, relation: `${g.kids}'s family · ${team.name}`, tier: 'adult' });
		for (const p of all<{ id: string; name: string }>(
			'SELECT u.id, u.name FROM roster r JOIN users u ON u.player_id = r.player_id WHERE r.team_id = ?',
			teamId
		)) {
			const tier = tierOfUserId(p.id);
			if (tier !== 'child' && !out.has(p.id)) out.set(p.id, { id: p.id, name: p.name, relation: `Player · ${team.name}`, tier });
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
export function requiredGuardianCopies(memberIds: string[]): string[] {
	const people = memberIds.map((uid) => {
		const row = get<{ player_id: string | null }>('SELECT player_id FROM users WHERE id = ?', uid);
		return { id: uid, playerId: row?.player_id ?? null, tier: tierOfUserId(uid) };
	});
	const adults = people.filter((p) => p.tier === 'adult');
	const required = new Set<string>();
	for (const minor of people.filter((p) => p.tier !== 'adult' && p.playerId)) {
		const guardians = guardianIdsForPlayer(minor.playerId!);
		const unrelatedAdult = adults.some((a) => !guardians.includes(a.id));
		if (unrelatedAdult) guardians.forEach((g) => required.add(g));
	}
	return [...required].filter((g) => !memberIds.includes(g));
}

export function createDirect(user: SessionUser, userIds: string[]) {
	if (!canMessage(user)) throw forbidden('Messaging is not available on this account');
	const targets = [...new Set(userIds)].filter((u) => u !== user.id);
	if (!targets.length) throw badRequest('Choose at least one person');
	const allowed = new Set(contacts(user).map((c) => c.id));
	for (const t of targets) {
		if (!allowed.has(t)) throw forbidden('You can only message people on your teams');
		if (tierOfUserId(t) === 'child') throw forbidden('Players under 13 cannot receive messages');
	}
	const members = [user.id, ...targets];
	const copies = requiredGuardianCopies(members);
	const finalSet = [...members, ...copies].sort();

	// Reuse an existing conversation with exactly these people.
	const candidates = all<{ channel_id: string; ids: string }>(
		`SELECT cm.channel_id, GROUP_CONCAT(cm.user_id) ids FROM channel_members cm JOIN channels c ON c.id = cm.channel_id
		 WHERE c.kind = 'direct' AND cm.channel_id IN (SELECT channel_id FROM channel_members WHERE user_id = ?) GROUP BY cm.channel_id`,
		user.id
	);
	const existing = candidates.find((c) => c.ids.split(',').sort().join(',') === finalSet.join(','));
	if (existing) return getChannel(user, existing.channel_id);

	const channelId = id('chn');
	run("INSERT INTO channels (id, kind, name, created_by, created_at) VALUES (?, 'direct', '', ?, ?)", channelId, user.id, now());
	for (const m of members) run("INSERT INTO channel_members (channel_id, user_id, reason) VALUES (?, ?, 'member')", channelId, m);
	for (const g of copies) run("INSERT INTO channel_members (channel_id, user_id, reason) VALUES (?, ?, 'guardian_copy')", channelId, g);
	if (copies.length) {
		const names = all<{ name: string }>(`SELECT name FROM users WHERE id IN (${copies.map(() => '?').join(',')})`, ...copies).map((r) => r.name);
		insertMessage(channelId, null, `${names.join(' and ')} ${names.length === 1 ? 'is' : 'are'} copied on this conversation because it includes a player under 18.`, true);
	}
	return getChannel(user, channelId);
}

function insertMessage(channelId: string, senderId: string | null, body: string, system = false): Message {
	const mid = id('msg');
	const ts = now();
	const res = run(
		'INSERT INTO messages (id, channel_id, sender_id, body, system, created_at) VALUES (?, ?, ?, ?, ?, ?)',
		mid,
		channelId,
		senderId,
		body,
		system ? 1 : 0,
		ts
	);
	const senderName = senderId ? get<{ name: string }>('SELECT name FROM users WHERE id = ?', senderId)!.name : null;
	const msg: Message = { id: mid, seq: Number(res.lastInsertRowid), channelId, senderId, senderName, body, system, createdAt: ts };
	bus.emit(channelId, msg);
	return msg;
}

export function postSystemMessage(teamId: string, body: string) {
	const c = get<{ id: string }>("SELECT id FROM channels WHERE team_id = ? AND kind = 'team'", teamId);
	if (c) insertMessage(c.id, null, body, true);
}

export function sendMessage(user: SessionUser, channelId: string, body: string): Message {
	const c = requireChannel(user, channelId);
	if (!canPost(user, c))
		throw forbidden(c.kind === 'announcements' ? 'Only coaches and managers can post announcements' : 'Messaging is not available on this account');
	const text = body?.trim();
	if (!text) throw badRequest('Message is empty');
	if (text.length > 4000) throw badRequest('Message is too long');

	if (c.kind === 'direct') {
		// Households change: re-check that every minor's guardians are still copied.
		const current = channelMemberIds(c);
		const missing = requiredGuardianCopies(current);
		for (const g of missing) run("INSERT OR IGNORE INTO channel_members (channel_id, user_id, reason) VALUES (?, ?, 'guardian_copy')", c.id, g);
	}
	const msg = insertMessage(c.id, user.id, text);
	markRead(user, c.id, msg.seq);
	const label = c.kind === 'direct' ? user.name : `${user.name} · ${c.team_name} ${c.name}`;
	notify(channelMemberIds(c), { kind: 'chat', title: label, body: text.slice(0, 140), channelId: c.id }, { except: user.id });
	return msg;
}

export function listMessages(user: SessionUser, channelId: string, opts: { after?: number; before?: number; limit?: number } = {}): Message[] {
	requireChannel(user, channelId);
	const limit = Math.min(opts.limit ?? 50, 200);
	const rows = all<{ id: string; seq: number; channel_id: string; sender_id: string | null; sender_name: string | null; body: string; system: number; created_at: string }>(
		`SELECT m.*, u.name sender_name FROM messages m LEFT JOIN users u ON u.id = m.sender_id
		 WHERE m.channel_id = ? AND m.seq > ? AND m.seq < ? ORDER BY m.seq ${opts.after ? 'ASC' : 'DESC'} LIMIT ?`,
		channelId,
		opts.after ?? 0,
		opts.before ?? Number.MAX_SAFE_INTEGER,
		limit
	);
	const list = rows.map<Message>((m) => ({
		id: m.id,
		seq: m.seq,
		channelId: m.channel_id,
		senderId: m.sender_id,
		senderName: m.sender_name,
		body: m.body,
		system: !!m.system,
		createdAt: m.created_at
	}));
	return opts.after ? list : list.reverse();
}

export function markRead(user: SessionUser, channelId: string, seq: number) {
	run(
		`INSERT INTO channel_reads (channel_id, user_id, last_read_seq) VALUES (?, ?, ?)
		 ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_seq = MAX(last_read_seq, excluded.last_read_seq)`,
		channelId,
		user.id,
		seq
	);
}

export function unreadTotal(user: SessionUser) {
	return listChannels(user).reduce((n, c) => n + c.unread, 0);
}
