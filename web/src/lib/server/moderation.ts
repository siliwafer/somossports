/**
 * Moderation: reports about people and things, and what Somos Sports staff do about them.
 *
 *  - Anyone signed in can report a person, team, club, organization, post, clip or ticketed event.
 *    Messages keep their own reports (chat.ts), reviewed by the team first; staff see those too.
 *  - Child-safety and fraud reports email staff straight away; everything lands in /ops/moderation.
 *  - The person reported is never told who reported them.
 *  - Actions: warn, remove content, suspend (no chat, posting or joining teams; paying what's owed
 *    still works), ban (signed out, can't sign back in), and trust for organizations and teams.
 */
import { all, get, run, now, id, publish } from './db.ts';
import { destroyAllSessions, loadUser, type SessionUser } from './auth.ts';
import { badRequest, notFound } from './errors.ts';
import { notify } from './notify.ts';
import { tl } from './locale.ts';
import { sendEmail } from './email.ts';
import { opsEmailAddresses, opsUserIds, requireStaff } from './staff.ts';
import { staffAudit } from './audit.ts';
import type { Trust } from './trust.ts';

export const REPORT_TARGETS = ['user', 'team', 'club', 'org', 'post', 'clip', 'ticket_event', 'stream'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];
export const REPORT_CATEGORIES = ['abuse', 'child_safety', 'fraud', 'spam', 'impersonation', 'other'] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
const URGENT: ReportCategory[] = ['child_safety', 'fraud'];

/** The name to show for what was reported, and the person responsible for it (if there is one). */
async function describe(kind: ReportTarget, targetId: string): Promise<{ label: string; subjectId: string | null } | null> {
	const one = <T>(sql: string) => get<T>(sql, targetId);
	switch (kind) {
		case 'user': {
			const r = await one<{ name: string }>('SELECT name FROM users WHERE id = ?');
			return r ? { label: r.name, subjectId: targetId } : null;
		}
		case 'team': {
			const r = await one<{ name: string; season: string }>('SELECT name, season FROM teams WHERE id = ?');
			return r ? { label: `${r.name} (${r.season})`, subjectId: null } : null;
		}
		case 'club': {
			const r = await one<{ name: string }>('SELECT name FROM clubs WHERE id = ?');
			return r ? { label: r.name, subjectId: null } : null;
		}
		case 'org': {
			const r = await one<{ name: string }>('SELECT name FROM organizations WHERE id = ?');
			return r ? { label: r.name, subjectId: null } : null;
		}
		case 'post': {
			const r = await one<{ user_id: string; name: string; caption: string | null }>('SELECT p.user_id, u.name, p.caption FROM profile_posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?');
			return r ? { label: `Post by ${r.name}${r.caption ? `: ${r.caption.slice(0, 60)}` : ''}`, subjectId: r.user_id } : null;
		}
		case 'clip': {
			const r = await one<{ created_by: string | null; title: string | null }>('SELECT created_by, title FROM clips WHERE id = ?');
			return r ? { label: `Clip${r.title ? `: ${r.title}` : ''}`, subjectId: r.created_by } : null;
		}
		case 'stream': {
			const r = await one<{ started_by: string | null; name: string | null; team: string; status: string }>(
				'SELECT s.started_by, u.name, t.name team, s.status FROM streams s JOIN events e ON e.id = s.event_id JOIN teams t ON t.id = e.team_id LEFT JOIN users u ON u.id = s.started_by WHERE s.id = ?'
			);
			return r ? { label: `${r.status === 'live' ? 'Live stream' : 'Game video'}: ${r.team}${r.name ? ` by ${r.name}` : ''}`, subjectId: r.started_by } : null;
		}
		case 'ticket_event': {
			const r = await one<{ title: string; org: string }>('SELECT e.title, o.name org FROM ticket_events e JOIN organizations o ON o.id = e.org_id WHERE e.id = ?');
			return r ? { label: `${r.title} (${r.org})`, subjectId: null } : null;
		}
	}
}

/** Report someone or something to Somos Sports. One open report per person per thing (a second one updates it). */
export async function fileReport(user: SessionUser, input: { targetKind?: unknown; targetId?: unknown; category?: unknown; reason?: unknown }) {
	const kind = REPORT_TARGETS.find((k) => k === input.targetKind);
	if (!kind) throw badRequest('Choose what you’re reporting');
	let targetId = typeof input.targetId === 'string' ? input.targetId : '';
	// The public ticket page knows its event by the sale link's code.
	if (kind === 'ticket_event') targetId = (await get<{ id: string }>('SELECT id FROM ticket_events WHERE id = ? OR code = ?', targetId, targetId))?.id ?? '';
	const category = REPORT_CATEGORIES.find((c) => c === input.category) ?? 'other';
	const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 1000) : '';
	if (!reason) throw badRequest('Say what’s wrong');
	if (kind === 'user' && targetId === user.id) throw badRequest('You can’t report yourself');
	const d = await describe(kind, targetId);
	if (!d) throw notFound('That’s no longer here');
	const open = await get<{ id: string }>("SELECT id FROM reports WHERE reporter_id = ? AND target_kind = ? AND target_id = ? AND status = 'open'", user.id, kind, targetId);
	if (open) {
		await run('UPDATE reports SET category = ?, reason = ? WHERE id = ?', category, reason, open.id);
		return { id: open.id };
	}
	const rid = id('rep');
	await run(
		'INSERT INTO reports (id, target_kind, target_id, target_label, subject_id, category, reason, reporter_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
		rid, kind, targetId, d.label.slice(0, 200), d.subjectId, category, reason, user.id, now()
	);
	const title = `Reported (${category.replace('_', ' ')}): ${d.label}`.slice(0, 120);
	await notify(await opsUserIds(), { kind: 'safety', title, body: reason.slice(0, 140), path: '/ops/moderation' });
	// A stream is also the team's business: its coaches can end it themselves (never the person streaming).
	if (kind === 'stream') {
		const s = (await get<{ team_id: string; event_id: string }>('SELECT e.team_id, s.event_id FROM streams s JOIN events e ON e.id = s.event_id WHERE s.id = ?', targetId))!;
		const coaches = (await all<{ user_id: string }>('SELECT user_id FROM team_staff WHERE team_id = ?', s.team_id)).map((r) => r.user_id).filter((u) => u !== d.subjectId && u !== user.id);
		await notify(coaches, { kind: 'safety', title: tl('A game video was reported'), body: tl('{0}: {1}', [d.label, reason.slice(0, 100)]), eventId: s.event_id });
	}
	if (URGENT.includes(category))
		for (const to of await opsEmailAddresses())
			await sendEmail({ to, subject: `Somos Sports: ${title}`, text: `A ${category.replace('_', ' ')} report needs review.\n\n${reason}\n\nOpen Moderation in the Somos Sports staff console.`, html: '' }).catch((err) =>
				console.error('[reports] email failed', err)
			);
	return { id: rid };
}

// ---------- The staff queue ----------

export interface QueueItem {
	id: string;
	source: 'report' | 'message';
	status: string;
	targetKind: string;
	targetId: string;
	targetLabel: string;
	category: string;
	reason: string;
	reporterId: string | null;
	reporterName: string | null;
	/** Reports this reporter has filed in all (a pattern of bad-faith reports shows here). */
	reporterFiled: number;
	subjectId: string | null;
	subjectName: string | null;
	/** Open or past reports against the same person, and against the same thing. */
	priorAgainstSubject: number;
	priorAgainstTarget: number;
	subjectSuspendedUntil: string | null;
	subjectBanned: boolean;
	/** For a reported stream: whether it's still live (staff can end it from the queue). */
	liveNow?: boolean;
	/** For a reported message: the message, a few around it, and where it was. */
	context: { id: string; sender: string | null; body: string; at: string; reported: boolean }[] | null;
	where: string | null;
	createdAt: string;
	resolution: string | null;
}

export async function moderationQueue(user: SessionUser, status: 'open' | 'closed' = 'open'): Promise<QueueItem[]> {
	requireStaff(user, 'lookup');
	const reportRows = await all<Record<string, any>>(
		`SELECT r.*, rp.name reporter_name, s.name subject_name, s.suspended_until, s.banned_at,
		   (SELECT COUNT(*) FROM reports x WHERE x.reporter_id = r.reporter_id) + (SELECT COUNT(*) FROM message_reports x WHERE x.reporter_id = r.reporter_id) reporter_filed,
		   (SELECT COUNT(*) FROM reports x WHERE r.subject_id IS NOT NULL AND x.subject_id = r.subject_id AND x.id != r.id) subj_prior,
		   (SELECT COUNT(*) FROM reports x WHERE x.target_kind = r.target_kind AND x.target_id = r.target_id AND x.id != r.id) target_prior
		 FROM reports r LEFT JOIN users rp ON rp.id = r.reporter_id LEFT JOIN users s ON s.id = r.subject_id
		 WHERE ${status === 'open' ? "r.status = 'open'" : "r.status != 'open'"} ORDER BY r.created_at DESC LIMIT 200`
	);
	const msgRows = await all<Record<string, any>>(
		`SELECT r.id, r.message_id, r.reason, r.category, r.status, r.resolution, r.created_at, r.reporter_id, rp.name reporter_name,
		   m.channel_id, m.seq, m.sender_id, s.name subject_name, s.suspended_until, s.banned_at,
		   c.kind channel_kind, c.name channel_name, t.name team_name,
		   (SELECT COUNT(*) FROM reports x WHERE x.reporter_id = r.reporter_id) + (SELECT COUNT(*) FROM message_reports x WHERE x.reporter_id = r.reporter_id) reporter_filed,
		   (SELECT COUNT(*) FROM message_reports x JOIN messages mx ON mx.id = x.message_id WHERE mx.sender_id = m.sender_id AND x.id != r.id)
		     + (SELECT COUNT(*) FROM reports x WHERE x.subject_id = m.sender_id) subj_prior,
		   (SELECT COUNT(*) FROM message_reports x WHERE x.message_id = r.message_id AND x.id != r.id) target_prior
		 FROM message_reports r JOIN messages m ON m.id = r.message_id JOIN channels c ON c.id = m.channel_id
		 LEFT JOIN teams t ON t.id = c.team_id LEFT JOIN users rp ON rp.id = r.reporter_id LEFT JOIN users s ON s.id = m.sender_id
		 WHERE ${status === 'open' ? "r.status = 'open'" : "r.status != 'open'"} ORDER BY r.created_at DESC LIMIT 200`
	);
	const out: QueueItem[] = reportRows.map((r) => ({
		id: r.id,
		source: 'report',
		status: r.status,
		targetKind: r.target_kind,
		targetId: r.target_id,
		targetLabel: r.target_label,
		category: r.category,
		reason: r.reason,
		reporterId: r.reporter_id,
		reporterName: r.reporter_name,
		reporterFiled: Number(r.reporter_filed),
		subjectId: r.subject_id,
		subjectName: r.subject_name,
		priorAgainstSubject: Number(r.subj_prior),
		priorAgainstTarget: Number(r.target_prior),
		subjectSuspendedUntil: r.suspended_until && r.suspended_until > now() ? r.suspended_until : null,
		subjectBanned: !!r.banned_at,
		context: null,
		where: null,
		createdAt: r.created_at,
		resolution: r.resolution
	}));
	for (const r of msgRows) {
		const around = await all<{ id: string; sender: string | null; body: string; created_at: string; deleted_at: string | null }>(
			`SELECT m.id, u.name sender, m.body, m.created_at, m.deleted_at FROM messages m LEFT JOIN users u ON u.id = m.sender_id
			 WHERE m.channel_id = ? AND m.seq BETWEEN ? AND ? ORDER BY m.seq`,
			r.channel_id, Number(r.seq) - 4, Number(r.seq) + 2
		);
		out.push({
			id: r.id,
			source: 'message',
			status: r.status,
			targetKind: 'message',
			targetId: r.message_id,
			targetLabel: `Message by ${r.subject_name ?? 'a deleted account'}`,
			category: r.category ?? 'other',
			reason: r.reason,
			reporterId: r.reporter_id,
			reporterName: r.reporter_name,
			reporterFiled: Number(r.reporter_filed),
			subjectId: r.sender_id,
			subjectName: r.subject_name,
			priorAgainstSubject: Number(r.subj_prior),
			priorAgainstTarget: Number(r.target_prior),
			subjectSuspendedUntil: r.suspended_until && r.suspended_until > now() ? r.suspended_until : null,
			subjectBanned: !!r.banned_at,
			context: around.map((m) => ({ id: m.id, sender: m.sender, body: m.deleted_at ? '(removed)' : m.body, at: m.created_at, reported: m.id === r.message_id })),
			where: r.channel_kind === 'direct' ? 'Private conversation' : `${r.team_name ?? ''} · ${r.channel_name}`,
			createdAt: r.created_at,
			resolution: r.resolution
		});
	}
	const streamIds = out.filter((q) => q.targetKind === 'stream').map((q) => q.targetId);
	if (streamIds.length) {
		const live = new Set((await all<{ id: string }>(`SELECT id FROM streams WHERE status = 'live' AND id IN (${streamIds.map(() => '?').join(', ')})`, ...streamIds)).map((r) => r.id));
		for (const q of out) if (q.targetKind === 'stream') q.liveNow = live.has(q.targetId);
	}
	// Child safety and fraud first, then oldest waiting longest.
	const rank = (q: QueueItem) => (URGENT.includes(q.category as ReportCategory) ? 0 : 1);
	return out.sort((a, b) => rank(a) - rank(b) || (status === 'open' ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt)));
}

/** Close a report: `actioned` (something was done, say what) or `dismissed`. */
export async function closeReport(user: SessionUser, reportId: string, input: { outcome?: unknown; note?: unknown }) {
	requireStaff(user, 'moderate');
	const outcome = input.outcome === 'actioned' ? 'actioned' : input.outcome === 'dismissed' ? 'dismissed' : null;
	if (!outcome) throw badRequest('outcome must be actioned or dismissed');
	const note = typeof input.note === 'string' ? input.note.trim().slice(0, 1000) : '';
	const resolution = `${outcome}${note ? `: ${note}` : ''}`;
	if (reportId.startsWith('rep_')) {
		const r = await get<{ subject_id: string | null; target_kind: string; target_id: string }>('SELECT subject_id, target_kind, target_id FROM reports WHERE id = ?', reportId);
		if (!r) throw notFound('Report not found');
		await run('UPDATE reports SET status = ?, resolved_by = ?, resolved_at = ?, resolution = ? WHERE id = ?', outcome, user.id, now(), resolution, reportId);
		await staffAudit(user, 'ops.report', { kind: r.target_kind, id: r.target_id, subjectId: r.subject_id }, { report: reportId, outcome });
	} else {
		const r = await get<{ sender_id: string | null; message_id: string }>('SELECT m.sender_id, r.message_id FROM message_reports r JOIN messages m ON m.id = r.message_id WHERE r.id = ?', reportId);
		if (!r) throw notFound('Report not found');
		await run("UPDATE message_reports SET status = 'resolved', resolved_by = ?, resolved_at = ?, resolution = ? WHERE id = ?", user.id, now(), resolution, reportId);
		await staffAudit(user, 'ops.report', { kind: 'message', id: r.message_id, subjectId: r.sender_id }, { report: reportId, outcome });
	}
}

// ---------- Acting on an account ----------

async function targetUser(userId: unknown) {
	const u = typeof userId === 'string' ? await loadUser(userId) : null;
	if (!u) throw notFound('Account not found');
	return u;
}

const noteOf = (v: unknown, max = 1000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Tell them, in the app and by email (never who reported them). */
async function tellUser(userId: string, email: string, title: string, body: string) {
	await notify([userId], { kind: 'safety', title, body: body.slice(0, 300) });
	await sendEmail({ to: email, subject: `Somos Sports: ${title}`, text: `${body}\n\nIf you think this is a mistake, reply to this email.`, html: '' }).catch((err) => console.error('[moderation] email', err));
}

export async function warnUser(user: SessionUser, userId: unknown, input: { message?: unknown; reportId?: unknown }) {
	requireStaff(user, 'moderate');
	const u = await targetUser(userId);
	const message = noteOf(input.message);
	if (!message) throw badRequest('Write the warning they’ll see');
	await tellUser(u.id, u.email, 'A note from Somos Sports', message);
	await staffAudit(user, 'ops.warn', { kind: 'user', id: u.id, subjectId: u.id }, { report: input.reportId ?? null });
}

export async function suspendUser(user: SessionUser, userId: unknown, input: { days?: unknown; reason?: unknown; reportId?: unknown }) {
	requireStaff(user, 'moderate');
	const u = await targetUser(userId);
	const days = Math.round(Number(input.days));
	if (!(days >= 1 && days <= 365)) throw badRequest('Suspend for 1 to 365 days');
	const reason = noteOf(input.reason, 500);
	if (!reason) throw badRequest('Say why (they’ll see it)');
	const until = new Date(Date.now() + days * 86400_000).toISOString();
	await run('UPDATE users SET suspended_until = ?, suspended_reason = ? WHERE id = ?', until, reason, u.id);
	await tellUser(u.id, u.email, 'Your account is suspended', `Until ${until.slice(0, 10)} you can’t send messages, post, or join teams. You can still see your schedule and pay anything you owe.\n\nWhy: ${reason}`);
	await staffAudit(user, 'ops.suspend', { kind: 'user', id: u.id, subjectId: u.id }, { days, until, report: input.reportId ?? null });
}

export async function unsuspendUser(user: SessionUser, userId: unknown) {
	requireStaff(user, 'moderate');
	const u = await targetUser(userId);
	await run('UPDATE users SET suspended_until = NULL, suspended_reason = NULL WHERE id = ?', u.id);
	await notify([u.id], { kind: 'safety', title: 'Your suspension was lifted', body: 'Everything works again.' });
	await staffAudit(user, 'ops.unsuspend', { kind: 'user', id: u.id, subjectId: u.id });
}

export async function banUser(user: SessionUser, userId: unknown, input: { reason?: unknown; reportId?: unknown }) {
	requireStaff(user, 'moderate');
	const u = await targetUser(userId);
	if (u.id === user.id) throw badRequest('You can’t ban yourself');
	const reason = noteOf(input.reason, 500);
	if (!reason) throw badRequest('Say why');
	await run('UPDATE users SET banned_at = ?, banned_reason = ? WHERE id = ?', now(), reason, u.id);
	await destroyAllSessions(u.id);
	await sendEmail({ to: u.email, subject: 'Somos Sports: your account was closed', text: `Your Somos Sports account was closed for breaking our rules.\n\nWhy: ${reason}\n\nIf you think this is a mistake, reply to this email.`, html: '' }).catch(
		(err) => console.error('[moderation] email', err)
	);
	await staffAudit(user, 'ops.ban', { kind: 'user', id: u.id, subjectId: u.id }, { report: input.reportId ?? null });
}

export async function unbanUser(user: SessionUser, userId: unknown) {
	requireStaff(user, 'moderate');
	const u = await targetUser(userId);
	await run('UPDATE users SET banned_at = NULL, banned_reason = NULL WHERE id = ?', u.id);
	await staffAudit(user, 'ops.unban', { kind: 'user', id: u.id, subjectId: u.id });
}

/** Take down a message, post or clip. Messages show as removed; posts and clips are gone. */
export async function removeContent(user: SessionUser, input: { kind?: unknown; id?: unknown; reportId?: unknown }) {
	requireStaff(user, 'moderate');
	const cid = typeof input.id === 'string' ? input.id : '';
	let owner: string | null = null;
	if (input.kind === 'message') {
		const m = await get<{ channel_id: string; seq: number; sender_id: string | null }>('SELECT channel_id, seq, sender_id FROM messages WHERE id = ?', cid);
		if (!m) throw notFound('Message not found');
		await run('UPDATE messages SET deleted_at = ? WHERE id = ?', now(), cid);
		await publish('tl_chat', JSON.stringify({ channelId: m.channel_id, seq: m.seq }));
		owner = m.sender_id;
	} else if (input.kind === 'post') {
		const p = await get<{ user_id: string }>('SELECT user_id FROM profile_posts WHERE id = ?', cid);
		if (!p) throw notFound('Post not found');
		await run('DELETE FROM profile_posts WHERE id = ?', cid);
		owner = p.user_id;
	} else if (input.kind === 'clip') {
		const c = await get<{ created_by: string | null }>('SELECT created_by FROM clips WHERE id = ?', cid);
		if (!c) throw notFound('Clip not found');
		await run('DELETE FROM clips WHERE id = ?', cid);
		owner = c.created_by;
	} else throw badRequest('Only messages, posts and clips can be removed');
	await staffAudit(user, 'ops.remove_content', { kind: String(input.kind), id: cid, subjectId: owner }, { report: input.reportId ?? null });
}

// ---------- Organizations and teams ----------

export async function setTrust(user: SessionUser, input: { kind?: unknown; id?: unknown; trust?: unknown; note?: unknown }) {
	requireStaff(user, 'trust');
	const table = input.kind === 'org' ? 'organizations' : input.kind === 'team' ? 'teams' : null;
	if (!table) throw badRequest('kind must be org or team');
	const trust = (['normal', 'watch', 'frozen'] as Trust[]).find((x) => x === input.trust);
	if (!trust) throw badRequest('trust must be normal, watch or frozen');
	const tid = typeof input.id === 'string' ? input.id : '';
	const note = noteOf(input.note, 500) || null;
	const res = await run(`UPDATE ${table} SET trust = ?, trust_note = ? WHERE id = ?`, trust, note, tid);
	if (!res.changes) throw notFound('Not found');
	await staffAudit(user, 'ops.trust', { kind: String(input.kind), id: tid }, { trust, note: note ? `[${note.length} characters]` : null });
	// Unfrozen: what was held goes out on the next payout sweep.
}

export async function setVerified(user: SessionUser, input: { kind?: unknown; id?: unknown; verified?: unknown }) {
	requireStaff(user, 'trust');
	const table = input.kind === 'org' ? 'organizations' : input.kind === 'team' ? 'teams' : null;
	if (!table) throw badRequest('kind must be org or team');
	const tid = typeof input.id === 'string' ? input.id : '';
	const res = await run(`UPDATE ${table} SET verified_at = ? WHERE id = ?`, input.verified ? now() : null, tid);
	if (!res.changes) throw notFound('Not found');
	await staffAudit(user, 'ops.verify', { kind: String(input.kind), id: tid }, { verified: !!input.verified });
}
