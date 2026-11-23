/**
 * Bringing a team's, club's or organization's existing data into TeamLedger.
 *
 * Someone who runs a team (or a club or organization) starts an import and uploads whatever
 * they have: spreadsheets, exports from other apps, PDFs, photos of paper forms. We read
 * what we can straight away (CSV, Excel and calendar files by their headings; small simple
 * files with Claude, within a spending cap) into a roster, schedule or form they check, edit
 * and apply themselves. Anything else, plus whatever they send us, waits for TeamLedger staff
 * (OPS_EMAILS), who download the files, process them however they like, and post back a
 * result for the customer to apply, or apply it for them.
 */
import { z } from 'zod';
import { all, get, run, now, id, inList, inviteCode, tx } from './db.ts';
import type { SessionUser } from './auth.ts';
import { loadUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { canManageRoster, canManageSchedule, clubRoles } from './policy.ts';
import { orgRoles } from './orgs.ts';
import { notify, teamAudience } from './notify.ts';
import { tl, t } from './locale.ts';
import { checkMediaToken, mediaToken } from './media.ts';
import { sendEmail } from './email.ts';
import { insertEvent } from './events.ts';
import { createForm } from './forms.ts';
import { createHousehold, KID_COLORS } from './households.ts';
import { kindFromName, readWithoutAi, textOf, zonedToUtc } from './importparse.ts';
import { aiEnabled, aiInput, readWithAi } from './importai.ts';
import type {
	EventType,
	ImportFile,
	ImportKind,
	ImportProject,
	ImportProposal,
	ImportScope,
	ImportStatus,
	ImportSummary,
	RosterRow,
	ScheduleRow
} from '../types.ts';

const FILE_MAX = 15 * 1024 * 1024;
/** Request body for one upload: a file as base64 plus a little JSON. */
export const IMPORT_MAX_BODY = Math.ceil((FILE_MAX * 4) / 3) + 64 * 1024;

// ---------- Who can do what ----------

/** TeamLedger staff who process imports by hand: OPS_EMAILS, comma-separated. */
export function isOps(user: SessionUser | null | undefined) {
	if (!user) return false;
	const list = (process.env.OPS_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
	return list.includes(user.email.toLowerCase());
}

/** Teams, clubs and organizations this person runs, and where things can go in each. */
export async function importScopes(user: SessionUser): Promise<ImportScope[]> {
	const out: ImportScope[] = [];
	const teams = await all<{ id: string; name: string }>(
		`SELECT t.id, t.name FROM team_staff s JOIN teams t ON t.id = s.team_id WHERE s.user_id = ? AND t.archived = 0 ORDER BY t.name`,
		user.id
	);
	for (const tm of teams) out.push({ kind: 'team', id: tm.id, name: tm.name, teams: [tm], leagues: [] });
	const clubs = await all<{ id: string; name: string }>(
		`SELECT DISTINCT c.id, c.name FROM club_roles r JOIN clubs c ON c.id = r.club_id WHERE r.user_id = ? AND r.role IN ('owner','director','registrar') ORDER BY c.name`,
		user.id
	);
	for (const c of clubs) {
		const clubTeams = await all<{ id: string; name: string }>('SELECT id, name FROM teams WHERE club_id = ? AND archived = 0 ORDER BY name', c.id);
		out.push({ kind: 'club', id: c.id, name: c.name, teams: clubTeams, leagues: [] });
	}
	const orgs = await all<{ id: string; name: string }>(
		`SELECT DISTINCT o.id, o.name FROM org_roles r JOIN organizations o ON o.id = r.org_id WHERE r.user_id = ? AND r.role = 'admin' ORDER BY o.name`,
		user.id
	);
	for (const o of orgs) {
		const leagues = await all<{ id: string; name: string }>('SELECT id, name FROM leagues WHERE org_id = ? ORDER BY name', o.id);
		out.push({ kind: 'org', id: o.id, name: o.name, teams: [], leagues });
	}
	return out;
}

async function canRunScope(user: SessionUser, kind: string, scopeId: string) {
	if (kind === 'team') return !!(await get('SELECT 1 FROM team_staff WHERE user_id = ? AND team_id = ?', user.id, scopeId));
	if (kind === 'club') return (await clubRoles(user.id, scopeId)).some((r) => ['owner', 'director', 'registrar'].includes(r));
	if (kind === 'org') return (await orgRoles(user.id, scopeId)).includes('admin');
	return false;
}

interface ImportRow {
	id: string;
	scope_kind: ImportScope['kind'];
	scope_id: string;
	title: string;
	note: string | null;
	status: ImportStatus;
	created_by: string;
	created_at: string;
	updated_at: string;
}

async function importRow(importId: unknown) {
	if (typeof importId !== 'string') throw notFound('Import not found');
	const r = await get<ImportRow>('SELECT * FROM imports WHERE id = ?', importId);
	if (!r) throw notFound('Import not found');
	return r;
}

/** The import, if this person may see it: whoever runs its team/club/org, or staff. */
async function requireImport(user: SessionUser, importId: unknown) {
	const r = await importRow(importId);
	if (isOps(user) || r.created_by === user.id || (await canRunScope(user, r.scope_kind, r.scope_id))) return r;
	throw notFound('Import not found');
}

async function scopeName(kind: string, scopeId: string) {
	const table = kind === 'team' ? 'teams' : kind === 'club' ? 'clubs' : 'organizations';
	return (await get<{ name: string }>(`SELECT name FROM ${table} WHERE id = ?`, scopeId))?.name ?? '';
}

async function targets(r: ImportRow) {
	if (r.scope_kind === 'team') return { teams: await all<{ id: string; name: string }>('SELECT id, name FROM teams WHERE id = ?', r.scope_id), leagues: [] };
	if (r.scope_kind === 'club') return { teams: await all<{ id: string; name: string }>('SELECT id, name FROM teams WHERE club_id = ? AND archived = 0 ORDER BY name', r.scope_id), leagues: [] };
	return { teams: [], leagues: await all<{ id: string; name: string }>('SELECT id, name FROM leagues WHERE org_id = ? ORDER BY name', r.scope_id) };
}

// ---------- Reading back ----------

interface FileRow {
	id: string;
	import_id: string;
	name: string;
	type: string;
	size: number;
	kind: ImportKind;
	kind_source: ImportFile['kindSource'];
	status: ImportFile['status'];
	proposal: string | null;
	note: string | null;
	applied_summary: string | null;
	created_at: string;
}
const FILE_COLS = 'id, import_id, name, type, size, kind, kind_source, status, proposal, note, applied_summary, created_at';

const fileUrl = (f: { id: string; size: number }) => (Number(f.size) > 0 ? `/api/v1/imports/files/${f.id}?t=${mediaToken(`imp:${f.id}`, 24 * 3600)}` : null);

const toFile = (f: FileRow): ImportFile => ({
	id: f.id,
	name: f.name,
	type: f.type,
	size: Number(f.size),
	url: fileUrl(f),
	kind: f.kind,
	kindSource: f.kind_source,
	status: f.status,
	proposal: f.proposal ? (JSON.parse(f.proposal) as ImportProposal) : null,
	// Our own notes (why a file wasn't read) are catalog keys; Claude's summaries pass through.
	note: f.note ? t(f.note) : null,
	appliedSummary: f.applied_summary,
	createdAt: f.created_at
});

async function toProject(r: ImportRow): Promise<ImportProject> {
	const files = await all<FileRow>(`SELECT ${FILE_COLS} FROM import_files WHERE import_id = ? ORDER BY created_at, id`, r.id);
	const messages = await all<{ id: string; name: string | null; staff: number; body: string; created_at: string }>(
		'SELECT m.id, u.name, m.staff, m.body, m.created_at FROM import_messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.import_id = ? ORDER BY m.created_at',
		r.id
	);
	const creator = await get<{ name: string }>('SELECT name FROM users WHERE id = ?', r.created_by);
	return {
		id: r.id,
		scope: { kind: r.scope_kind, id: r.scope_id, name: await scopeName(r.scope_kind, r.scope_id) },
		title: r.title,
		note: r.note,
		status: r.status,
		createdBy: creator?.name ?? '',
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		files: files.map(toFile),
		messages: messages.map((m) => ({ id: m.id, author: m.name, staff: !!m.staff, body: m.body, createdAt: m.created_at })),
		targets: await targets(r),
		autoRead: aiEnabled()
	};
}

export async function getImport(user: SessionUser, importId: unknown) {
	return toProject(await requireImport(user, importId));
}

async function summaries(rows: ImportRow[], withEmail = false): Promise<ImportSummary[]> {
	if (!rows.length) return [];
	const counts = await all<{ import_id: string; files: number; ready: number; waiting: number }>(
		`SELECT import_id, COUNT(*)::int files, COUNT(*) FILTER (WHERE status = 'ready')::int ready, COUNT(*) FILTER (WHERE status = 'queued')::int waiting
		 FROM import_files WHERE import_id IN (${inList(rows.map((r) => r.id))}) GROUP BY import_id`,
		...rows.map((r) => r.id)
	);
	const people = await all<{ id: string; name: string; email: string }>(
		`SELECT id, name, email FROM users WHERE id IN (${inList(rows.map((r) => r.created_by))})`,
		...rows.map((r) => r.created_by)
	);
	return Promise.all(
		rows.map(async (r) => {
			const c = counts.find((x) => x.import_id === r.id);
			const p = people.find((x) => x.id === r.created_by);
			return {
				id: r.id,
				scope: { kind: r.scope_kind, id: r.scope_id, name: await scopeName(r.scope_kind, r.scope_id) },
				title: r.title,
				status: r.status,
				files: Number(c?.files ?? 0),
				ready: Number(c?.ready ?? 0),
				waiting: Number(c?.waiting ?? 0),
				createdBy: p?.name ?? '',
				...(withEmail ? { createdByEmail: p?.email ?? '' } : {}),
				updatedAt: r.updated_at
			};
		})
	);
}

/** Imports for everything this person runs, newest first. */
export async function listImports(user: SessionUser): Promise<ImportSummary[]> {
	const scopes = await importScopes(user);
	const rows = await all<ImportRow>('SELECT * FROM imports WHERE created_by = ? ORDER BY updated_at DESC', user.id);
	for (const s of scopes) {
		for (const r of await all<ImportRow>('SELECT * FROM imports WHERE scope_kind = ? AND scope_id = ? ORDER BY updated_at DESC', s.kind, s.id))
			if (!rows.some((x) => x.id === r.id)) rows.push(r);
	}
	return summaries(rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at)));
}

// ---------- Starting and uploading ----------

export async function createImport(user: SessionUser, input: { scopeKind?: unknown; scopeId?: unknown; title?: unknown; note?: unknown }) {
	const kind = input.scopeKind;
	if (kind !== 'team' && kind !== 'club' && kind !== 'org') throw badRequest('Choose a team, club or organization');
	if (typeof input.scopeId !== 'string' || !(await canRunScope(user, kind, input.scopeId))) throw forbidden('You can only import data for a team, club or organization you run');
	const title = (typeof input.title === 'string' && input.title.trim().slice(0, 120)) || t('Data from {0}', [await scopeName(kind, input.scopeId)]);
	const ts = now();
	const iid = id('imp');
	await run(
		'INSERT INTO imports (id, scope_kind, scope_id, title, note, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
		iid,
		kind,
		input.scopeId,
		title,
		typeof input.note === 'string' ? input.note.trim().slice(0, 4000) || null : null,
		'open',
		user.id,
		ts,
		ts
	);
	return getImport(user, iid);
}

export async function updateImport(user: SessionUser, importId: unknown, input: { title?: unknown; note?: unknown }) {
	const r = await requireImport(user, importId);
	if (typeof input.title === 'string' && input.title.trim()) await run('UPDATE imports SET title = ? WHERE id = ?', input.title.trim().slice(0, 120), r.id);
	if (input.note !== undefined) await run('UPDATE imports SET note = ? WHERE id = ?', typeof input.note === 'string' ? input.note.trim().slice(0, 4000) || null : null, r.id);
	await touch(r.id);
	return getImport(user, r.id);
}

const touch = (importId: string) => run('UPDATE imports SET updated_at = ? WHERE id = ?', now(), importId);

async function teamZone(r: ImportRow) {
	const teamId = r.scope_kind === 'team' ? r.scope_id : (await targets(r)).teams[0]?.id;
	return (teamId && (await get<{ timezone: string }>('SELECT timezone FROM teams WHERE id = ?', teamId))?.timezone) || 'America/Los_Angeles';
}

/**
 * Upload one file: { name, type?, data (base64) }. Spreadsheets and calendars are read at
 * once; small simple files go to Claude in the background (when on and within budget);
 * everything else waits to be sent to staff.
 */
export async function addFile(user: SessionUser, importId: unknown, input: { name?: unknown; type?: unknown; data?: unknown }, opts: { wait?: boolean } = {}) {
	const r = await requireImport(user, importId);
	if (r.status === 'done') throw badRequest('This import is finished. Start a new one to add more.');
	if (typeof input.data !== 'string') throw badRequest('Choose a file to upload');
	const bytes = Buffer.from(input.data.replace(/^data:[^;,]*;base64,/, ''), 'base64');
	if (!bytes.length) throw badRequest('That file is empty');
	if (bytes.length > FILE_MAX) throw badRequest('That file is too large (15 MB at most). Send a link in the notes instead.');
	const name = (typeof input.name === 'string' ? input.name : 'file').replace(/[\\/\u0000-\u001f]/g, '').trim().slice(0, 160) || 'file';
	const type = typeof input.type === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(input.type) ? input.type : 'application/octet-stream';
	const fid = id('imf');
	const ts = now();
	const proposal = await readWithoutAi(bytes, name, type, await teamZone(r)).catch(() => null);
	await run(
		`INSERT INTO import_files (id, import_id, name, type, size, data, kind, kind_source, status, proposal, note, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 'rule', ?, ?, NULL, ?, ?)`,
		fid,
		r.id,
		name,
		type,
		bytes.length,
		bytes.toString('base64'),
		proposal?.kind ?? kindFromName(name),
		proposal ? 'ready' : 'received',
		proposal ? JSON.stringify(proposal) : null,
		ts,
		ts
	);
	await touch(r.id);
	if (!proposal) {
		const job = readFileWithAi(fid);
		if (opts.wait) await job;
		else void job.catch((err) => console.error('[imports] reading failed', err));
	}
	return getImport(user, r.id);
}

/** Claude reads a file that our parser couldn't, if it's simple and within budget. */
export async function readFileWithAi(fileId: string, opts: { force?: boolean } = {}) {
	const f = await get<FileRow & { data: string }>(`SELECT ${FILE_COLS}, data FROM import_files WHERE id = ?`, fileId);
	if (!f || (!opts.force && f.status !== 'received')) return;
	if (!aiEnabled()) return;
	const bytes = Buffer.from(f.data, 'base64');
	const text = await textOf(bytes, f.name).catch(() => null);
	const input = aiInput(bytes, f.name, f.type, text);
	if ('reason' in input) {
		await run("UPDATE import_files SET note = ?, updated_at = ? WHERE id = ?", input.reason, now(), f.id);
		return;
	}
	await run("UPDATE import_files SET status = 'reading', updated_at = ? WHERE id = ?", now(), f.id);
	const result = await readWithAi(input.blocks, { importId: f.import_id, fileId: f.id });
	if (result.ok) {
		await run(
			`UPDATE import_files SET kind = ?, kind_source = 'ai', status = ?, proposal = ?, note = ?, updated_at = ? WHERE id = ?`,
			result.kind,
			result.proposal ? 'ready' : 'received',
			result.proposal ? JSON.stringify(result.proposal) : null,
			result.summary.slice(0, 300),
			now(),
			f.id
		);
	} else {
		await run("UPDATE import_files SET status = 'received', note = ?, updated_at = ? WHERE id = ?", result.reason, now(), f.id);
	}
	await touch(f.import_id);
}

/** Start an empty roster, schedule or form to type in (or paste into) by hand. */
export async function addTyped(user: SessionUser, importId: unknown, kind: unknown) {
	const r = await requireImport(user, importId);
	const proposal: ImportProposal =
		kind === 'roster'
			? { kind: 'roster', rows: [] }
			: kind === 'schedule'
				? { kind: 'schedule', events: [] }
				: kind === 'form'
					? { kind: 'form', form: { title: '', body: null, fields: [] } }
					: (() => {
							throw badRequest('Choose a roster, schedule or form');
						})();
	const name = proposal.kind === 'roster' ? t('Roster typed in') : proposal.kind === 'schedule' ? t('Schedule typed in') : t('Form typed in');
	const ts = now();
	await run(
		`INSERT INTO import_files (id, import_id, name, type, size, data, kind, kind_source, status, proposal, created_at, updated_at)
		 VALUES (?, ?, ?, 'text/plain', 0, '', ?, 'person', 'ready', ?, ?, ?)`,
		id('imf'),
		r.id,
		name,
		proposal.kind,
		JSON.stringify(proposal),
		ts,
		ts
	);
	await touch(r.id);
	return getImport(user, r.id);
}

async function fileOf(user: SessionUser, fileId: unknown) {
	if (typeof fileId !== 'string') throw notFound('File not found');
	const f = await get<FileRow>(`SELECT ${FILE_COLS} FROM import_files WHERE id = ?`, fileId);
	if (!f) throw notFound('File not found');
	const r = await requireImport(user, f.import_id);
	return { f, r };
}

export async function deleteFile(user: SessionUser, fileId: unknown) {
	const { f, r } = await fileOf(user, fileId);
	if (f.status === 'applied') throw badRequest('This was already applied, so it stays as a record');
	await run('DELETE FROM import_files WHERE id = ?', f.id);
	await touch(r.id);
	return getImport(user, r.id);
}

/** The bytes behind a file link (for the uploader, their team and staff). */
export async function importFileBytes(fileId: string, token: string | null) {
	if (!checkMediaToken(`imp:${fileId}`, token)) return null;
	const f = await get<{ name: string; type: string; data: string }>('SELECT name, type, data FROM import_files WHERE id = ?', fileId);
	return f && f.data ? { name: f.name, type: f.type, bytes: Buffer.from(f.data, 'base64') } : null;
}

// ---------- Editing what was read ----------

const Ns = z.string().trim().max(300).nullable();
const RosterRowZ = z.object({
	firstName: z.string().trim().max(100),
	lastName: z.string().trim().max(100),
	birthdate: Ns,
	jersey: z.string().trim().max(10).nullable(),
	position: Ns,
	guardianName: Ns,
	guardianEmail: Ns,
	guardianPhone: Ns
});
const ScheduleRowZ = z.object({
	type: z.enum(['game', 'practice', 'tournament', 'expo', 'event']),
	title: Ns,
	opponent: Ns,
	homeAway: z.enum(['home', 'away', 'neutral']).nullable(),
	date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	start: z.string().regex(/^\d{2}:\d{2}$/),
	end: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
	locationName: Ns,
	address: Ns,
	notes: z.string().trim().max(2000).nullable()
});
const FormZ = z.object({
	title: z.string().trim().max(120),
	body: z.string().max(20000).nullable(),
	fields: z.array(z.object({ label: z.string().trim().min(1).max(200), type: z.enum(['text', 'longtext', 'yesno', 'date']), required: z.boolean() })).max(30)
});
const ProposalZ = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('roster'), rows: z.array(RosterRowZ).max(500), warnings: z.array(z.string()).optional() }),
	z.object({ kind: z.literal('schedule'), events: z.array(ScheduleRowZ).max(500), warnings: z.array(z.string()).optional() }),
	z.object({ kind: z.literal('form'), form: FormZ, warnings: z.array(z.string()).optional() })
]);

/** Check a roster, schedule or form someone edited or pasted in (also what staff post back). */
export function parseProposal(input: unknown): ImportProposal {
	const r = ProposalZ.safeParse(input);
	if (!r.success) {
		const issue = r.error.issues[0];
		throw badRequest(`That doesn’t look right: ${issue.path.join('.')} ${issue.message}`.trim());
	}
	return r.data as ImportProposal;
}

/** Save edits to what was read (or typed in), and optionally change what kind of file it is. */
export async function saveProposal(user: SessionUser, fileId: unknown, input: { proposal?: unknown; kind?: unknown }) {
	const { f, r } = await fileOf(user, fileId);
	if (f.status === 'applied') throw badRequest('This was already applied');
	if (input.proposal !== undefined && input.proposal !== null) {
		const p = parseProposal(input.proposal);
		await run("UPDATE import_files SET proposal = ?, kind = ?, status = 'ready', updated_at = ? WHERE id = ?", JSON.stringify(p), p.kind, now(), f.id);
	} else if (typeof input.kind === 'string' && ['roster', 'schedule', 'form', 'contacts', 'payments', 'other'].includes(input.kind)) {
		await run("UPDATE import_files SET kind = ?, kind_source = 'person', updated_at = ? WHERE id = ?", input.kind, now(), f.id);
	}
	await touch(r.id);
	return getImport(user, r.id);
}

// ---------- Applying ----------

/** Put a reviewed roster, schedule or form into TeamLedger. Staff apply as the person who started the import. */
export async function applyFile(user: SessionUser, fileId: unknown, input: { teamId?: unknown; leagueId?: unknown; proposal?: unknown; invite?: unknown }, origin: string) {
	const { f, r } = await fileOf(user, fileId);
	if (f.status === 'applied') throw badRequest('This was already applied');
	const proposal = input.proposal !== undefined ? parseProposal(input.proposal) : f.proposal ? parseProposal(JSON.parse(f.proposal)) : null;
	if (!proposal) throw badRequest('There’s nothing to apply yet');
	const actor = isOps(user) && user.id !== r.created_by ? ((await loadUser(r.created_by)) ?? user) : user;
	const where = await targets(r);
	let summary: string;
	if (proposal.kind === 'roster' || proposal.kind === 'schedule') {
		const teamId = typeof input.teamId === 'string' ? input.teamId : where.teams.length === 1 ? where.teams[0].id : null;
		if (!teamId || !where.teams.some((x) => x.id === teamId)) throw badRequest('Choose which team this goes on');
		summary =
			proposal.kind === 'roster'
				? await applyRoster(actor, teamId, proposal.rows, { invite: input.invite !== false, origin })
				: await applySchedule(actor, teamId, proposal.events);
	} else {
		const teamId = typeof input.teamId === 'string' && where.teams.some((x) => x.id === input.teamId) ? input.teamId : undefined;
		const leagueId = typeof input.leagueId === 'string' && where.leagues.some((x) => x.id === input.leagueId) ? input.leagueId : undefined;
		if (!teamId && !leagueId) {
			if (where.teams.length === 1) return applyFile(user, fileId, { ...input, teamId: where.teams[0].id }, origin);
			if (where.leagues.length === 1) return applyFile(user, fileId, { ...input, leagueId: where.leagues[0].id }, origin);
			throw badRequest('Choose which team or league this form is for');
		}
		if (!proposal.form.title) throw badRequest('Give the form a title');
		if (!proposal.form.fields.length && !proposal.form.body) throw badRequest('Add at least one question');
		await createForm(actor, teamId ? { teamId } : { leagueId }, {
			kind: /medical/i.test(proposal.form.title) ? 'medical' : /waiver|release/i.test(proposal.form.title) ? 'waiver' : 'custom',
			title: proposal.form.title,
			body: proposal.form.body,
			fields: proposal.form.fields
		});
		summary = t('Created the form “{0}”', [proposal.form.title]);
	}
	await run("UPDATE import_files SET status = 'applied', proposal = ?, applied_summary = ?, updated_at = ? WHERE id = ?", JSON.stringify(proposal), summary, now(), f.id);
	await touch(r.id);
	return getImport(user, r.id);
}

const validBirthdate = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && Date.parse(s) < Date.now() && Number(s.slice(0, 4)) > 1900;

/**
 * Players onto a team. Each family gets its own household with the kids in it, and the
 * guardian an email to set up their login (a household invite). Families who already use
 * TeamLedger get the team's family code instead, so they add their own kids.
 */
async function applyRoster(user: SessionUser, teamId: string, rows: RosterRow[], opts: { invite: boolean; origin: string }) {
	if (!(await canManageRoster(user, teamId))) throw forbidden('Only coaches can add players to this team');
	const team = (await get<{ name: string }>('SELECT name FROM teams WHERE id = ?', teamId))!;
	const missing = rows.filter((x) => x.firstName && !validBirthdate(x.birthdate));
	if (missing.length) throw badRequest(t('Add a birthdate for {0} (it decides what each player can do in the app)', [missing.slice(0, 3).map((x) => x.firstName).join(', ') + (missing.length > 3 ? '…' : '')]));
	const roster = await all<{ first_name: string; last_name: string; birthdate: string }>(
		'SELECT p.first_name, p.last_name, p.birthdate FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ?',
		teamId
	);
	const already = (x: RosterRow) => roster.some((p) => p.first_name.toLowerCase() === x.firstName.toLowerCase() && p.last_name.toLowerCase() === x.lastName.toLowerCase() && p.birthdate === x.birthdate);
	const families = new Map<string, RosterRow[]>();
	for (const x of rows.filter((x) => x.firstName && !already(x))) {
		const key = x.guardianEmail?.toLowerCase() || `${x.lastName.toLowerCase()}|${(x.guardianName ?? '').toLowerCase()}|${x.firstName.toLowerCase()}`;
		families.set(key, [...(families.get(key) ?? []), x]);
	}
	let added = 0;
	let invited = 0;
	let existing = 0;
	const familyCode = (await get<{ code: string }>("SELECT code FROM invites WHERE team_id = ? AND kind = 'team_family' ORDER BY created_at DESC LIMIT 1", teamId))?.code;
	for (const kids of families.values()) {
		const email = kids[0].guardianEmail?.toLowerCase() ?? null;
		const user0 = email ? await get<{ id: string }>('SELECT id FROM users WHERE lower(email) = ?', email) : null;
		if (user0) {
			// They already have a household: they add their own kids with the team code.
			existing++;
			if (opts.invite && familyCode) {
				await sendEmail({
					to: email!,
					subject: t('{0} is on TeamLedger', [team.name]),
					text: t('{0} added {1} to {2}. Open TeamLedger, tap Join with an invite code on the Me tab and enter {3}, then pick your player.', [user.name, kids.map((k) => k.firstName).join(' & '), team.name, familyCode]),
					html: ''
				});
			}
			continue;
		}
		await tx(async () => {
			const hid = await createHousehold(`${kids[0].lastName || kids[0].firstName} family`);
			for (const [i, k] of kids.entries()) {
				const pid = id('ply');
				await run(
					'INSERT INTO players (id, household_id, first_name, last_name, birthdate, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
					pid,
					hid,
					k.firstName.slice(0, 100),
					(k.lastName || '').slice(0, 100),
					k.birthdate,
					KID_COLORS[i % KID_COLORS.length],
					now()
				);
				await run('INSERT INTO roster (team_id, player_id, jersey, position, joined_at) VALUES (?, ?, ?, ?, ?)', teamId, pid, k.jersey, k.position, now());
				added++;
			}
			if (email && opts.invite) {
				const code = inviteCode();
				await run(
					"INSERT INTO invites (code, kind, household_id, created_by, expires_at, created_at) VALUES (?, 'household', ?, ?, ?, ?)",
					code,
					hid,
					user.id,
					new Date(Date.now() + 30 * 86400_000).toISOString(),
					now()
				);
				const link = `${opts.origin}/signup?invite=${code}`;
				await sendEmail({
					to: email,
					subject: t('{0} added {1} to {2} on TeamLedger', [user.name, kids.map((k) => k.firstName).join(' & '), team.name]),
					text: t('Set up your family’s login to see the schedule, RSVP and chat with the team: {0}\n\nThe link works for 30 days. Each parent or guardian can have their own login.', [link]),
					html: ''
				});
				invited++;
			}
		});
	}
	const parts = [t('Added {0} players to {1}', [added, team.name])];
	if (invited) parts.push(t('emailed {0} families to set up their login', [invited]));
	if (existing) parts.push(t('{0} families already use TeamLedger and were sent the team code', [existing]));
	const skipped = rows.length - rows.filter((x) => x.firstName && !already(x)).length;
	if (skipped) parts.push(t('{0} were already on the roster', [skipped]));
	return parts.join('; ') + '.';
}

const DEFAULT_MINUTES: Record<EventType, number> = { game: 90, practice: 90, tournament: 480, expo: 240, event: 60 };

/** Events onto a team's schedule, in the team's time zone; the team hears once, not per event. */
async function applySchedule(user: SessionUser, teamId: string, events: ScheduleRow[]) {
	if (!(await canManageSchedule(user, teamId))) throw forbidden('Only coaches and team managers can add to this schedule');
	const team = (await get<{ name: string; timezone: string }>('SELECT name, timezone FROM teams WHERE id = ?', teamId))!;
	const have = await all<{ starts_at: string; opponent: string | null; title: string | null }>('SELECT starts_at, opponent, title FROM events WHERE team_id = ?', teamId);
	let added = 0;
	let skipped = 0;
	for (const e of events) {
		const startsAt = zonedToUtc(e.date, e.start, team.timezone);
		let endsAt = e.end ? zonedToUtc(e.date, e.end, team.timezone) : '';
		if (!endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) endsAt = new Date(Date.parse(startsAt) + DEFAULT_MINUTES[e.type] * 60_000).toISOString();
		if (have.some((h) => Date.parse(h.starts_at) === Date.parse(startsAt) && (h.opponent ?? h.title ?? '') === (e.opponent ?? e.title ?? ''))) {
			skipped++;
			continue;
		}
		await insertEvent(
			teamId,
			{ type: e.type, title: e.title, opponent: e.opponent, homeAway: e.homeAway, startsAt, endsAt, locationName: e.locationName, address: e.address, notes: e.notes },
			user.id,
			{ quiet: true }
		);
		added++;
	}
	if (added)
		await notify(await teamAudience(teamId), { kind: 'event_created', title: tl("New on {0}'s schedule", [team.name]), body: tl('{0} events were added. Open the schedule to see them.', [added]), path: `/teams/${teamId}` }, { except: user.id });
	return t('Added {0} events to {1}', [added, team.name]) + (skipped ? t('; {0} were already on the schedule', [skipped]) : '') + '.';
}

// ---------- Handing it to TeamLedger staff ----------

/** Send everything not yet applied to staff, with an optional note. */
export async function submitImport(user: SessionUser, importId: unknown, input: { note?: unknown }, origin: string) {
	const r = await requireImport(user, importId);
	if (typeof input.note === 'string' && input.note.trim()) await addMessage(user, r.id, input.note, false);
	await run("UPDATE import_files SET status = 'queued', updated_at = ? WHERE import_id = ? AND status IN ('received', 'failed')", now(), r.id);
	await run("UPDATE imports SET status = 'submitted', updated_at = ? WHERE id = ?", now(), r.id);
	const ops = (process.env.OPS_EMAILS ?? '').split(',').map((e) => e.trim()).filter(Boolean);
	const project = await getImport(user, r.id);
	for (const to of ops)
		await sendEmail({
			to,
			subject: `Import to process: ${project.scope.name} (${project.title})`,
			text: `${user.name} sent ${project.files.length} file(s) for ${project.scope.name}.\n\n${origin}/ops/imports/${r.id}`,
			html: ''
		}).catch((err) => console.error('[imports] could not email ops', err));
	return project;
}

async function addMessage(user: SessionUser, importId: string, body: unknown, staff: boolean) {
	if (typeof body !== 'string' || !body.trim()) throw badRequest('Write a message');
	await run('INSERT INTO import_messages (id, import_id, user_id, staff, body, created_at) VALUES (?, ?, ?, ?, ?, ?)', id('imm'), importId, user.id, staff ? 1 : 0, body.trim().slice(0, 4000), now());
	await touch(importId);
}

/** A message on the import, from the customer or (in the ops view) from staff. */
export async function postMessage(user: SessionUser, importId: unknown, input: { body?: unknown }) {
	const r = await requireImport(user, importId);
	const staff = isOps(user) && user.id !== r.created_by;
	await addMessage(user, r.id, input.body, staff);
	if (staff)
		await notify([r.created_by], { kind: 'import_update', title: tl('TeamLedger: {0}', [r.title]), body: String(input.body).trim().slice(0, 140), path: `/import/${r.id}` });
	return getImport(user, r.id);
}

// ---------- Staff ----------

function requireOps(user: SessionUser) {
	if (!isOps(user)) throw notFound('Not found');
}

export async function opsImports(user: SessionUser, status?: string | null) {
	requireOps(user);
	const rows = status
		? await all<ImportRow>('SELECT * FROM imports WHERE status = ? ORDER BY updated_at DESC LIMIT 200', status)
		: await all<ImportRow>("SELECT * FROM imports ORDER BY CASE status WHEN 'submitted' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'open' THEN 2 ELSE 3 END, updated_at DESC LIMIT 200");
	return summaries(rows, true);
}

export async function opsGetImport(user: SessionUser, importId: unknown) {
	requireOps(user);
	const r = await importRow(importId);
	const creator = await get<{ name: string; email: string }>('SELECT name, email FROM users WHERE id = ?', r.created_by);
	return { ...(await toProject(r)), createdByEmail: creator?.email ?? '' };
}

/** Staff move an import along (and tell the customer when it's done). */
export async function opsSetStatus(user: SessionUser, importId: unknown, input: { status?: unknown; message?: unknown }) {
	requireOps(user);
	const r = await importRow(importId);
	const status = (['open', 'submitted', 'in_progress', 'done'] as const).find((s) => s === input.status);
	if (!status) throw badRequest('Unknown status');
	await run('UPDATE imports SET status = ?, updated_at = ? WHERE id = ?', status, now(), r.id);
	if (typeof input.message === 'string' && input.message.trim()) await addMessage(user, r.id, input.message, true);
	if (status === 'done' || (typeof input.message === 'string' && input.message.trim()))
		await notify([r.created_by], {
			kind: 'import_update',
			title: status === 'done' ? tl('Your data is in: {0}', [r.title]) : tl('TeamLedger: {0}', [r.title]),
			body: typeof input.message === 'string' && input.message.trim() ? input.message.trim().slice(0, 140) : tl('Open it to see what was added.'),
			path: `/import/${r.id}`
		});
	return opsGetImport(user, r.id);
}

/**
 * Staff post back a result they worked out themselves (by hand, or with Claude off the API):
 * the same JSON a review screen edits. The customer reviews and applies it.
 */
export async function opsSetResult(user: SessionUser, fileId: unknown, input: { proposal?: unknown; note?: unknown }) {
	requireOps(user);
	if (typeof fileId !== 'string') throw notFound('File not found');
	const f = await get<FileRow>(`SELECT ${FILE_COLS} FROM import_files WHERE id = ?`, fileId);
	if (!f) throw notFound('File not found');
	const p = parseProposal(typeof input.proposal === 'string' ? JSON.parse(input.proposal) : input.proposal);
	await run(
		"UPDATE import_files SET proposal = ?, kind = ?, kind_source = 'staff', status = 'ready', note = ?, updated_at = ? WHERE id = ?",
		JSON.stringify(p),
		p.kind,
		typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 300) : f.note,
		now(),
		f.id
	);
	const r = await importRow(f.import_id);
	await run("UPDATE imports SET status = CASE WHEN status = 'submitted' THEN 'in_progress' ELSE status END, updated_at = ? WHERE id = ?", now(), r.id);
	await notify([r.created_by], {
		kind: 'import_update',
		title: tl('Ready to review: {0}', [f.name]),
		body: tl(p.kind === 'roster' ? 'We read it into a roster. Check it and apply it when it looks right.' : p.kind === 'schedule' ? 'We read it into a schedule. Check it and apply it when it looks right.' : 'We rebuilt it as a form. Check it and apply it when it looks right.'),
		path: `/import/${r.id}`
	});
	return opsGetImport(user, r.id);
}

/** Staff ask Claude to read one file now (still within the spending caps). */
export async function opsReadWithAi(user: SessionUser, fileId: unknown) {
	requireOps(user);
	if (typeof fileId !== 'string') throw notFound('File not found');
	const f = await get<{ import_id: string }>('SELECT import_id FROM import_files WHERE id = ?', fileId);
	if (!f) throw notFound('File not found');
	await readFileWithAi(fileId, { force: true });
	return opsGetImport(user, f.import_id);
}
