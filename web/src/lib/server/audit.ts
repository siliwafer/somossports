/**
 * The audit log: what people change in the app, and everything Somos Sports staff do.
 *
 *  - Every API call that changes something is written by hooks.server.ts (auditRequest): who, the
 *    route, what it was done to (the route's first segment and its id), the outcome, and a short,
 *    redacted summary of what was sent. Passwords, tokens, codes, files and message text never are.
 *  - Staff actions are written explicitly (audit) with the person they affect as the subject, so
 *    they show on that person's history too. They are never edited or removed.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { all, get, run, now } from './db.ts';
import type { SessionUser } from './auth.ts';
import { isOps } from './staff.ts';

export interface AuditEntry {
	actor?: Pick<SessionUser, 'id' | 'name'> | null;
	staff?: boolean;
	action: string;
	targetKind?: string | null;
	targetId?: string | null;
	subjectId?: string | null;
	detail?: Record<string, unknown> | null;
	status?: number | null;
	ip?: string | null;
	client?: string | null;
}

export async function audit(e: AuditEntry) {
	await run(
		`INSERT INTO audit_log (actor_id, actor_name, staff, action, target_kind, target_id, subject_id, detail, status, ip, client, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		e.actor?.id ?? null,
		e.actor?.name ?? null,
		e.staff ? 1 : 0,
		e.action.slice(0, 200),
		e.targetKind ?? null,
		e.targetId ?? null,
		e.subjectId ?? null,
		e.detail ? JSON.stringify(e.detail).slice(0, 4000) : null,
		e.status ?? null,
		e.ip ?? null,
		e.client ?? null,
		now()
	);
}

/** A staff action, on the affected person's history too. */
export function staffAudit(user: SessionUser, action: string, target: { kind?: string; id?: string | null; subjectId?: string | null }, detail?: Record<string, unknown>) {
	return audit({ actor: user, staff: true, action, targetKind: target.kind ?? null, targetId: target.id ?? null, subjectId: target.subjectId ?? null, detail });
}

// ---------- Requests ----------

const HIDE = /pass|token|secret|code|card|cvc|cvv|key|signature|image|photo|file|data|content|answers|signed/i;
const TEXT = /^(body|message|note|reason|caption|about|text)$/i;

/** What was sent, short and safe to keep: no secrets, no files, no message text. */
export function summarize(body: unknown): Record<string, unknown> | null {
	if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(body as Record<string, unknown>).slice(0, 30)) {
		if (HIDE.test(k)) out[k] = '[hidden]';
		else if (typeof v === 'string' && TEXT.test(k)) out[k] = `[${v.length} characters]`;
		else if (typeof v === 'string') out[k] = v.length > 120 ? `${v.slice(0, 120)}…` : v;
		else if (typeof v === 'number' || typeof v === 'boolean' || v === null) out[k] = v;
		else if (Array.isArray(v)) out[k] = `[${v.length} item${v.length === 1 ? '' : 's'}]`;
		else out[k] = '{…}';
	}
	return out;
}

/** Calls not worth keeping: reading receipts, device check-ins, payment webhooks (logged by what they do). */
const SKIP = [/\/read$/, /^\/api\/v1\/devices/, /^\/api\/v1\/stripe/, /^\/api\/v1\/ops\//, /^\/api\/v1\/public\//, /\/heartbeat$/, /^\/api\/v1\/me\/locale/];

const KINDS: Record<string, string> = { matches: 'match', families: 'family', 'free-agents': 'free_agent', 'ticket-events': 'ticket_event', 'venue-sections': 'venue_section', 'share-links': 'share_link' };
export function kindOf(segment: string) {
	return KINDS[segment] ?? segment.replace(/-/g, '_').replace(/s$/, '');
}

export function auditable(method: string, path: string) {
	return path.startsWith('/api/v1/') && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !SKIP.some((r) => r.test(path));
}

export async function auditRequest(event: RequestEvent, status: number, summary: Record<string, unknown> | null) {
	const path = event.url.pathname;
	const route = event.route.id ?? path;
	const segment = path.split('/')[3] ?? '';
	let actor: Pick<SessionUser, 'id' | 'name'> | null = event.locals.user ?? null;
	// Signing in or up: who it was for (failed sign-ins on an account are worth seeing too).
	if (!actor && segment === 'auth' && typeof summary?.email === 'string') {
		const u = await get<{ id: string; name: string }>('SELECT id, name FROM users WHERE lower(email) = ?', summary.email.trim().toLowerCase());
		if (u) actor = u;
	}
	if (!actor && status >= 400) return; // anonymous noise
	const id = (event.params as Record<string, string | undefined>).id ?? null;
	await audit({
		actor,
		staff: isOps(event.locals.user),
		action: `${event.request.method} ${route}`,
		targetKind: segment === 'auth' ? 'account' : kindOf(segment),
		targetId: id,
		subjectId: actor?.id ?? null,
		detail: summary,
		status,
		ip: (() => {
			try {
				return event.getClientAddress();
			} catch {
				return null;
			}
		})(),
		client: event.request.headers.get('x-client') ?? (event.request.headers.get('authorization') ? 'app' : 'web')
	});
}

// ---------- Reading it back ----------

export interface AuditRow {
	id: number;
	actorId: string | null;
	actorName: string | null;
	staff: boolean;
	action: string;
	label: string;
	targetKind: string | null;
	targetId: string | null;
	subjectId: string | null;
	detail: Record<string, unknown> | null;
	status: number | null;
	ip: string | null;
	client: string | null;
	createdAt: string;
}

/** Plain words for the routes people use most; anything else shows as the route. */
const LABELS: [RegExp, string][] = [
	[/^POST \/api\/v1\/auth\/login$/, 'Signed in'],
	[/^POST \/api\/v1\/auth\/logout$/, 'Signed out'],
	[/^POST \/api\/v1\/auth\/signup$/, 'Signed up'],
	[/^POST \/api\/v1\/auth\/forgot$/, 'Asked for a password reset'],
	[/^POST \/api\/v1\/auth\/reset$/, 'Reset their password'],
	[/^POST \/api\/v1\/auth\/verify/, 'Confirmed their email'],
	[/^POST \/api\/v1\/channels\/\[id\]\/messages$/, 'Sent a message'],
	[/^POST \/api\/v1\/channels$/, 'Started a conversation'],
	[/^POST \/api\/v1\/messages\/\[id\]\/report$/, 'Reported a message'],
	[/^POST \/api\/v1\/reports$/, 'Filed a report'],
	[/^DELETE \/api\/v1\/messages\/\[id\]$/, 'Deleted a message'],
	[/^POST \/api\/v1\/teams$/, 'Created a team'],
	[/^PATCH \/api\/v1\/teams\/\[id\]$/, 'Changed team details'],
	[/^POST \/api\/v1\/invites\/.*accept/, 'Accepted an invite'],
	[/^POST \/api\/v1\/teams\/\[id\]\/join/, 'Asked to join a team'],
	[/^POST \/api\/v1\/events$|^POST \/api\/v1\/teams\/\[id\]\/events$/, 'Created an event'],
	[/^PATCH \/api\/v1\/events\/\[id\]$/, 'Changed an event'],
	[/^DELETE \/api\/v1\/events\/\[id\]$/, 'Deleted an event'],
	[/rsvp/, 'Answered an RSVP'],
	[/^POST \/api\/v1\/payments\/\[id\]\/checkout$/, 'Started a payment'],
	[/refund/, 'Refunded a payment'],
	[/^POST \/api\/v1\/teams\/\[id\]\/charges$/, 'Charged the team'],
	[/^POST \/api\/v1\/ticket-events\/\[code\]\/orders$|orders$/, 'Ordered tickets'],
	[/^POST \/api\/v1\/household\/players$/, 'Added a player'],
	[/^DELETE \/api\/v1\/me$/, 'Deleted their account'],
	[/^PATCH \/api\/v1\/me$/, 'Changed their account'],
	[/^POST \/api\/v1\/links\/\[code\]\/accept$/, 'Linked a family'],
	[/^POST \/api\/v1\/imports/, 'Worked on an import'],
	[/^(POST|PATCH|DELETE) \/api\/v1\/venue/, 'Changed a venue'],
	[/^ops\.refund/, 'Staff refunded a payment'],
	[/^ops\.suspend$/, 'Staff suspended the account'],
	[/^ops\.unsuspend$/, 'Staff lifted the suspension'],
	[/^ops\.ban$/, 'Staff banned the account'],
	[/^ops\.unban$/, 'Staff lifted the ban'],
	[/^ops\.warn$/, 'Staff sent a warning'],
	[/^ops\.remove_content$/, 'Staff removed content'],
	[/^ops\.trust$/, 'Staff changed trust'],
	[/^ops\.verify$/, 'Staff verified'],
	[/^ops\.email$/, 'Staff changed the email'],
	[/^ops\.move_player$/, 'Staff moved a player'],
	[/^ops\.move_role$/, 'Staff moved a role'],
	[/^ops\.family_link$/, 'Staff fixed a family invite'],
	[/^ops\.view_as$/, 'Staff viewed the app as them'],
	[/^ops\.signout$/, 'Staff signed them out everywhere'],
	[/^ops\.resend_verification$/, 'Staff resent email confirmation'],
	[/^ops\.password_reset$/, 'Staff sent a password reset'],
	[/^ops\.consent_resend$/, 'Staff resent a consent request'],
	[/^ops\.export$/, 'Staff exported their data'],
	[/^ops\.delete_account$/, 'Staff deleted the account'],
	[/^ops\.staff/, 'Staff roles changed'],
	[/^ops\.report/, 'Staff handled a report'],
	[/^ops\.dispute/, 'Staff updated a dispute'],
	[/^ops\.venue/, 'Staff changed a venue'],
	[/^ops\.stream_end$/, 'Staff ended a live stream']
];

export function labelFor(action: string, status: number | null) {
	const hit = LABELS.find(([r]) => r.test(action));
	const label = hit ? hit[1] : action;
	if (status && status >= 400) return `${label} (failed: ${status})`;
	return label;
}

type Raw = { id: number; actor_id: string | null; actor_name: string | null; staff: number; action: string; target_kind: string | null; target_id: string | null; subject_id: string | null; detail: string | null; status: number | null; ip: string | null; client: string | null; created_at: string };

function toRow(r: Raw): AuditRow {
	let detail: Record<string, unknown> | null = null;
	try {
		detail = r.detail ? JSON.parse(r.detail) : null;
	} catch {
		detail = null;
	}
	return {
		id: Number(r.id),
		actorId: r.actor_id,
		actorName: r.actor_name,
		staff: !!r.staff,
		action: r.action,
		label: labelFor(r.action, r.status),
		targetKind: r.target_kind,
		targetId: r.target_id,
		subjectId: r.subject_id,
		detail,
		status: r.status,
		ip: r.ip,
		client: r.client,
		createdAt: r.created_at
	};
}

export interface AuditQuery {
	userId?: string;
	targetKind?: string;
	targetId?: string;
	staffOnly?: boolean;
	before?: number;
	limit?: number;
}

/** Newest first, a page at a time (pass the last id as `before`). */
export async function readAudit(q: AuditQuery): Promise<AuditRow[]> {
	const where: string[] = [];
	const params: (string | number)[] = [];
	if (q.userId) {
		where.push('(actor_id = ? OR subject_id = ?)');
		params.push(q.userId, q.userId);
	}
	if (q.targetKind && q.targetId) {
		where.push('target_kind = ? AND target_id = ?');
		params.push(q.targetKind, q.targetId);
	}
	if (q.staffOnly) where.push('staff = 1');
	if (q.before) {
		where.push('id < ?');
		params.push(q.before);
	}
	const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 500);
	const rows = await all<Raw>(`SELECT * FROM audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ${limit}`, ...params);
	return rows.map(toRow);
}
