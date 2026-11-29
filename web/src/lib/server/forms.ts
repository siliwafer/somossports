/**
 * Forms: waivers, medical forms and custom questions, from a team (every
 * player on its roster) or a league (every player on a team accepted into
 * it). A guardian (or an adult player for themselves) fills one in per
 * player and signs with their typed name. Medical answers are visible only
 * to the family and the team's staff.
 *
 * The text can place fields right in its sentences (formdoc.ts). Each
 * signature is a sealed record (seal.ts): what was shown, what was answered,
 * who signed and how, hash-chained and timestamped by a public authority.
 * Signing again adds a new record; the old one is kept.
 *
 * Eligibility: a division can set a birthdate window; rosters are checked
 * when a team registers and when the organizer looks at registrations.
 */
import { tl, t, requestLocale } from './locale.ts';
import { all, get, run, now, id, inList, tx } from './db.ts';
import { appendSeal, timestampRecord } from './seal.ts';
import { isAuto, placedIds } from '../formdoc.ts';
import type { SessionUser } from './auth.ts';
import { badRequest, forbidden, notFound } from './errors.ts';
import { ageOn, canManageSchedule, canRsvpFor, guardianIdsForPlayer, isGuardian, myPlayerIds, requireTeamAccess, tierForAge, userTier } from './policy.ts';
import { postStaffNotice, sendMessage } from './chat.ts';
import { orgRoles } from './orgs.ts';
import { notify, teamAudience } from './notify.ts';
import type { Eligibility, Form, FormField, FormResponse, FormSigned, FormStatus, FormTodo } from '../types.ts';

interface FormRow {
	id: string;
	org_id: string | null;
	league_id: string | null;
	team_id: string | null;
	kind: Form['kind'];
	title: string;
	body: string | null;
	fields: string;
	created_at: string;
	archived_at: string | null;
	version: number;
	from_name: string;
}

const FORM_SELECT = `SELECT f.*, COALESCE(t.name, l.name, '') from_name FROM forms f LEFT JOIN teams t ON t.id = f.team_id LEFT JOIN leagues l ON l.id = f.league_id`;

/** Players a form applies to. */
async function playersFor(f: Pick<FormRow, 'team_id' | 'league_id'>) {
	if (f.team_id)
		return all<{ id: string; first_name: string; last_name: string; household_id: string }>(
			'SELECT p.id, p.first_name, p.last_name, p.household_id FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ? ORDER BY p.first_name',
			f.team_id
		);
	return all<{ id: string; first_name: string; last_name: string; household_id: string }>(
		`SELECT DISTINCT p.id, p.first_name, p.last_name, p.household_id FROM divisions d JOIN division_teams dt ON dt.division_id = d.id AND dt.status = 'accepted'
		 JOIN roster r ON r.team_id = dt.team_id JOIN players p ON p.id = r.player_id WHERE d.league_id = ? ORDER BY p.first_name`,
		f.league_id
	);
}

async function canManageForm(user: SessionUser, f: Pick<FormRow, 'team_id' | 'org_id'>) {
	if (f.team_id) return canManageSchedule(user, f.team_id);
	return !!f.org_id && (await orgRoles(user.id, f.org_id)).includes('admin');
}

async function toForm(user: SessionUser, f: FormRow): Promise<Form> {
	const players = await playersFor(f);
	const done = players.length
		? Number((await get<{ n: number }>(`SELECT COUNT(*)::int n FROM form_responses WHERE form_id = ? AND superseded_at IS NULL AND player_id IN (${inList(players.map((p) => p.id))})`, f.id, ...players.map((p) => p.id)))!.n)
		: 0;
	const canManage = await canManageForm(user, f);
	return {
		id: f.id,
		kind: f.kind,
		// The built-in waiver and medical forms read in each person's language.
		title: t(f.title),
		body: f.body ? t(f.body) : f.body,
		fields: (JSON.parse(f.fields) as FormField[]).map((x) => ({ ...x, label: t(x.label) })),
		teamId: f.team_id,
		leagueId: f.league_id,
		from: f.from_name,
		createdAt: f.created_at,
		done,
		total: players.length,
		canManage,
		version: Number(f.version ?? 1),
		// The text can be edited until anyone signs it; after that, signed copies must match what was shown.
		editable: canManage && !f.archived_at && !(await get('SELECT 1 FROM form_responses WHERE form_id = ?', f.id))
	};
}

const TEMPLATES: Record<Form['kind'], { body: string | null; fields: FormField[] }> = {
	waiver: {
		body: 'I, {{signer}}, am the parent or legal guardian of {{player}} (born {{birthdate}}), or I am that player and an adult.\n\nI understand that playing sports involves a risk of injury. I give permission for {{player}} to take part with {{team}}, and I release the team, its coaches and the organization from claims arising from ordinary participation.\n\nI agree that coaches may seek emergency medical care for {{player}} if I cannot be reached.',
		fields: []
	},
	medical: {
		body: 'Medical information for {{player}} (born {{birthdate}}). Shared only with your family and the team’s coaches and managers.',
		fields: [
			{ id: 'allergies', label: 'Allergies', type: 'longtext', required: false },
			{ id: 'conditions', label: 'Medical conditions (asthma, diabetes, etc.)', type: 'longtext', required: false },
			{ id: 'medications', label: 'Medications coaches should know about', type: 'longtext', required: false },
			{ id: 'contact', label: 'Emergency contact name and phone', type: 'text', required: true },
			{ id: 'insurance', label: 'Health insurance provider', type: 'text', required: false }
		]
	},
	custom: { body: null, fields: [] }
};

function parseFields(v: unknown): FormField[] {
	if (!Array.isArray(v)) return [];
	const seen = new Set<string>();
	return v.slice(0, 30).flatMap((f, i) => {
		const label = typeof f?.label === 'string' ? f.label.trim().slice(0, 200) : '';
		if (!label) return [];
		const type = ['text', 'longtext', 'yesno', 'date', 'checkbox'].includes(f.type) ? f.type : 'text';
		let fid = typeof f.id === 'string' && /^[\w-]{1,40}$/.test(f.id) && !isAuto(f.id) ? f.id : `q${i + 1}`;
		while (seen.has(fid) || isAuto(fid)) fid = `${fid}x`;
		seen.add(fid);
		return [{ id: fid, label, type, required: !!f.required }];
	});
}

/** Edit a form's title, text and fields. Only until someone signs it. */
export async function updateForm(user: SessionUser, formId: string, input: { title?: unknown; body?: unknown; fields?: unknown }) {
	const f = await get<FormRow>(`${FORM_SELECT} WHERE f.id = ?`, formId);
	if (!f || f.archived_at) throw notFound('Form not found');
	if (!(await canManageForm(user, f))) throw forbidden();
	if (await get('SELECT 1 FROM form_responses WHERE form_id = ?', formId)) throw badRequest('Someone has already signed this form, so its text can’t change. Make a new form instead.');
	const title = typeof input.title === 'string' ? input.title.trim().slice(0, 120) : f.title;
	if (!title) throw badRequest('Give the form a title');
	const body = typeof input.body === 'string' ? input.body.trim().slice(0, 8000) || null : f.body;
	const fields = input.fields !== undefined ? parseFields(input.fields) : (JSON.parse(f.fields) as FormField[]);
	await run('UPDATE forms SET title = ?, body = ?, fields = ?, version = version + 1 WHERE id = ?', title, body, JSON.stringify(fields), formId);
	return getForm(user, formId);
}

/** The built-in waiver or medical form, to start the editor from. */
export function formTemplate(kind: unknown) {
	const k = (['waiver', 'medical', 'custom'] as const).find((x) => x === kind) ?? 'custom';
	const tpl = TEMPLATES[k];
	return {
		kind: k,
		title: k === 'waiver' ? t('Participation waiver') : k === 'medical' ? t('Medical information') : '',
		body: tpl.body ? t(tpl.body) : '',
		fields: tpl.fields.map((x) => ({ ...x, label: t(x.label) }))
	};
}

/** Create a form for a team (coach) or a league (organization admin). Templates fill in a standard waiver or medical form. */
export async function createForm(user: SessionUser, scope: { teamId?: string; leagueId?: string }, input: { kind?: unknown; title?: unknown; body?: unknown; fields?: unknown }) {
	const kind = (['waiver', 'medical', 'custom'] as const).find((k) => k === input.kind) ?? 'custom';
	let orgId: string | null = null;
	if (scope.teamId) {
		if (!(await canManageSchedule(user, scope.teamId))) throw forbidden('Only coaches and managers can add forms');
	} else if (scope.leagueId) {
		const l = await get<{ org_id: string }>('SELECT org_id FROM leagues WHERE id = ?', scope.leagueId);
		if (!l) throw notFound('League not found');
		if (!(await orgRoles(user.id, l.org_id)).includes('admin')) throw forbidden('Only organization admins can add league forms');
		orgId = l.org_id;
		// One waiver (or medical form) per league: a second tap opens the one already there, without telling every family again.
		if (kind !== 'custom') {
			const existing = await get<{ id: string }>('SELECT id FROM forms WHERE league_id = ? AND kind = ? AND archived_at IS NULL ORDER BY created_at LIMIT 1', scope.leagueId, kind);
			if (existing) return getForm(user, existing.id);
		}
	} else throw badRequest('A form belongs to a team or a league');
	const tpl = TEMPLATES[kind];
	const title = (typeof input.title === 'string' && input.title.trim().slice(0, 120)) || (kind === 'waiver' ? 'Participation waiver' : kind === 'medical' ? 'Medical information' : '');
	if (!title) throw badRequest('Give the form a title');
	const fields = input.fields !== undefined ? parseFields(input.fields) : tpl.fields;
	const body = typeof input.body === 'string' && input.body.trim() ? input.body.trim().slice(0, 8000) : tpl.body;
	const fid = id('frm');
	await run(
		'INSERT INTO forms (id, org_id, league_id, team_id, kind, title, body, fields, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
		fid,
		orgId,
		scope.leagueId ?? null,
		scope.teamId ?? null,
		kind,
		title,
		body,
		JSON.stringify(fields),
		user.id,
		now()
	);
	const f = (await get<FormRow>(`${FORM_SELECT} WHERE f.id = ?`, fid))!;
	const families = new Set<string>();
	if (f.team_id) for (const u of await teamAudience(f.team_id)) families.add(u);
	else for (const t of await all<{ team_id: string }>("SELECT dt.team_id FROM divisions d JOIN division_teams dt ON dt.division_id = d.id AND dt.status = 'accepted' WHERE d.league_id = ?", f.league_id)) for (const u of await teamAudience(t.team_id)) families.add(u);
	await notify([...families], { kind: 'form', title: tl('{0}: {1}', [f.from_name, title]), body: tl("Please fill this in for your player.") }, { except: user.id });
	return toForm(user, f);
}

export async function deleteForm(user: SessionUser, formId: string) {
	const f = await get<FormRow>(`${FORM_SELECT} WHERE f.id = ?`, formId);
	if (!f) throw notFound('Form not found');
	if (!(await canManageForm(user, f))) throw forbidden();
	// Signed forms are records: once anyone has answered, the form is archived rather than deleted.
	if (await get('SELECT 1 FROM form_responses WHERE form_id = ?', formId)) await run('UPDATE forms SET archived_at = ? WHERE id = ?', new Date().toISOString(), formId);
	else await run('DELETE FROM forms WHERE id = ?', formId);
}

/** Forms on a team (its own, and its leagues'). */
async function formRowsForTeam(teamId: string) {
	return all<FormRow>(
		`${FORM_SELECT} WHERE f.archived_at IS NULL AND (f.team_id = ?
		 OR f.league_id IN (SELECT d.league_id FROM division_teams dt JOIN divisions d ON d.id = dt.division_id WHERE dt.team_id = ? AND dt.status = 'accepted'))
		 ORDER BY f.created_at`,
		teamId,
		teamId
	);
}

export async function teamForms(user: SessionUser, teamId: string): Promise<Form[]> {
	await requireTeamAccess(user, teamId);
	return Promise.all((await formRowsForTeam(teamId)).map((f) => toForm(user, f)));
}

export async function leagueForms(user: SessionUser, leagueId: string): Promise<Form[]> {
	return Promise.all((await all<FormRow>(`${FORM_SELECT} WHERE f.league_id = ? AND f.archived_at IS NULL ORDER BY f.created_at`, leagueId)).map((f) => toForm(user, f)));
}

/** Guardians, and adult players for themselves. Teens with their own login see forms but don't sign them. */
function signsForms(user: SessionUser) {
	return isGuardian(user) && (!user.playerId || userTier(user) === 'adult');
}

/** Forms still to fill in for your players. */
export async function formTodos(user: SessionUser): Promise<FormTodo[]> {
	if (!signsForms(user)) return [];
	const mine = await myPlayerIds(user);
	if (!mine.length) return [];
	const teams = await all<{ team_id: string; team_name: string; player_id: string; first_name: string; last_name: string | null; birthdate: string | null }>(
		`SELECT r.team_id, t.name team_name, p.id player_id, p.first_name, p.last_name, p.birthdate FROM roster r JOIN players p ON p.id = r.player_id JOIN teams t ON t.id = r.team_id WHERE r.player_id IN (${inList(mine)})`,
		...mine
	);
	const out: FormTodo[] = [];
	const seen = new Set<string>();
	for (const t of teams) {
		if (!(await canRsvpFor(user, t.player_id))) continue;
		for (const f of await formRowsForTeam(t.team_id)) {
			const key = `${f.id}:${t.player_id}`;
			if (seen.has(key)) continue;
			seen.add(key);
			if (await get('SELECT 1 FROM form_responses WHERE form_id = ? AND player_id = ? AND superseded_at IS NULL', f.id, t.player_id)) continue;
			out.push({
				form: await toForm(user, f),
				playerId: t.player_id,
				playerName: t.first_name,
				auto: { player: `${t.first_name} ${t.last_name ?? ''}`.trim(), birthdate: t.birthdate, team: t.team_name }
			});
		}
	}
	return out;
}

export async function getForm(user: SessionUser, formId: string) {
	const f = await get<FormRow>(`${FORM_SELECT} WHERE f.id = ?`, formId);
	if (!f) throw notFound('Form not found');
	const players = await playersFor(f);
	const mine = new Set(await myPlayerIds(user));
	if (!(await canManageForm(user, f)) && !players.some((p) => mine.has(p.id))) throw notFound('Form not found');
	const form = await toForm(user, f);
	// What this family has signed, for their own copies.
	const own = players.filter((p) => mine.has(p.id));
	const signed = own.length
		? await all<{ id: string; player_id: string; player_name: string | null; signed_at: string; record_hash: string | null }>(
				`SELECT id, player_id, player_name, signed_at, record_hash FROM form_responses WHERE form_id = ? AND superseded_at IS NULL AND player_id IN (${inList(own.map((p) => p.id))}) ORDER BY signed_at`,
				formId,
				...own.map((p) => p.id)
			)
		: [];
	form.signed = signed.map((r): FormSigned => ({ responseId: r.id, playerId: r.player_id, playerName: r.player_name ?? '', signedAt: r.signed_at, sealed: !!r.record_hash }));
	return form;
}

/** What the signer agrees to by signing here. Kept, in their language, in each record. */
export const CONSENT = 'I agree to sign electronically. My typed name is my signature, the same as signing on paper, and I agree to get my copy of this record electronically.';

/** Fill in and sign a form for one of your players. Adds a sealed record; an earlier signature is kept, marked superseded. */
export async function submitForm(
	user: SessionUser,
	formId: string,
	input: { playerId?: unknown; answers?: unknown; signedName?: unknown; consent?: unknown; today?: unknown },
	meta: { ip?: string; userAgent?: string } = {}
) {
	const f = await get<FormRow>(`${FORM_SELECT} WHERE f.id = ?`, formId);
	if (!f) throw notFound('Form not found');
	if (f.archived_at) throw badRequest('This form was removed by the team. Nothing more to sign here.');
	const playerId = typeof input.playerId === 'string' ? input.playerId : '';
	if (!(await canRsvpFor(user, playerId)) || !(await playersFor(f)).some((p) => p.id === playerId)) throw forbidden('You can only fill this in for your own player');
	// Waivers and medical forms are signed by a parent or guardian, or by an adult player for themself.
	if (!signsForms(user)) throw forbidden('A parent or guardian signs this one. Ask them to open it in Somos Sports.');
	// Older apps don't ask; the record says so. Saying no is a no.
	if (input.consent === false) throw badRequest('Check the box to agree to sign electronically');
	const fields = JSON.parse(f.fields) as FormField[];
	const raw = (typeof input.answers === 'object' && input.answers) || {};
	const answers: Record<string, string> = {};
	for (const field of fields) {
		const v = (raw as Record<string, unknown>)[field.id];
		let text = typeof v === 'string' ? v.trim().slice(0, 2000) : typeof v === 'boolean' ? (v ? 'yes' : 'no') : '';
		if (field.type === 'checkbox') text = text === 'yes' || text === 'true' ? 'yes' : '';
		if (field.type === 'yesno' && text && text !== 'yes' && text !== 'no') text = '';
		if (field.type === 'date' && text && !/^\d{4}-\d{2}-\d{2}$/.test(text)) throw badRequest(`“${t(field.label)}” needs a date`);
		if (field.required && !text) throw badRequest(field.type === 'checkbox' ? `Check “${t(field.label)}” to continue` : `“${t(field.label)}” is required`);
		if (text) answers[field.id] = text;
	}
	const signed = typeof input.signedName === 'string' ? input.signedName.trim().slice(0, 100) : '';
	if (signed.length < 2) throw badRequest('Type your full name to sign');

	const player = (await get<{ first_name: string; last_name: string | null; birthdate: string | null }>('SELECT first_name, last_name, birthdate FROM players WHERE id = ?', playerId))!;
	const playerName = `${player.first_name} ${player.last_name ?? ''}`.trim();
	// A league form names the player's own team in that league.
	const team = f.team_id
		? f.from_name
		: ((
				await get<{ name: string }>(
					`SELECT t.name FROM roster r JOIN teams t ON t.id = r.team_id JOIN division_teams dt ON dt.team_id = t.id AND dt.status = 'accepted' JOIN divisions d ON d.id = dt.division_id
					 WHERE r.player_id = ? AND d.league_id = ? ORDER BY t.name LIMIT 1`,
					playerId,
					f.league_id
				)
			)?.name ?? f.from_name);
	const signedAt = now();
	// The signer's own calendar date (they may be a day off UTC), else UTC's.
	const utc = signedAt.slice(0, 10);
	const today = typeof input.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.today) && Math.abs(Date.parse(input.today) - Date.parse(utc)) <= 86_400_000 ? input.today : utc;
	const auto = { player: playerName, birthdate: player.birthdate ?? '', team, signer: signed, date: today };
	const locale = requestLocale();
	const shownFields = fields.map((x) => ({ ...x, label: t(x.label) }));
	const rid = id('frs');
	const payload = {
		v: 1,
		record: rid,
		form: { id: f.id, version: Number(f.version ?? 1), kind: f.kind, title: t(f.title), body: f.body ? t(f.body) : null, fields: shownFields, from: f.from_name },
		locale,
		// The text it was translated from, when it was shown translated.
		original: locale !== 'en' ? { title: f.title, body: f.body, fields } : undefined,
		player: { id: playerId, name: playerName, birthdate: player.birthdate },
		auto,
		answers,
		signature: { name: signed, method: 'typed', userId: user.id, account: user.email },
		consent: input.consent === true ? t(CONSENT) : null,
		signedAt,
		ip: meta.ip ?? null,
		userAgent: meta.userAgent?.slice(0, 300) ?? null
	};
	await tx(async () => {
		await run('UPDATE form_responses SET superseded_at = ? WHERE form_id = ? AND player_id = ? AND superseded_at IS NULL', signedAt, formId, playerId);
		await run(
			`INSERT INTO form_responses (id, form_id, player_id, answers, signed_name, signed_by, signed_at, player_name, consent, ip, user_agent)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			rid,
			formId,
			playerId,
			JSON.stringify(answers),
			signed,
			user.id,
			signedAt,
			playerName,
			input.consent === true ? 1 : 0,
			payload.ip,
			payload.userAgent
		);
		await appendSeal(rid, payload);
	});
	// Timestamp after commit, without making the family wait; the hourly sweep retries.
	void timestampRecord(rid).catch((err) => console.error('[tsa]', err));
	const form = await toForm(user, f);
	return { ...form, responseId: rid };
}

/**
 * Remind everyone whose player hasn't signed yet: a notification that opens the form for
 * that player. With `chat`, the reminder and a link also go in the team's parents chat.
 */
export async function remindForm(user: SessionUser, formId: string, input: { chat?: unknown }, origin: string) {
	const f = await get<FormRow>(`${FORM_SELECT} WHERE f.id = ?`, formId);
	if (!f) throw notFound('Form not found');
	if (!(await canManageForm(user, f))) throw forbidden();
	const players = await playersFor(f);
	const signed = new Set(
		players.length
			? (await all<{ player_id: string }>(`SELECT player_id FROM form_responses WHERE form_id = ? AND superseded_at IS NULL AND player_id IN (${inList(players.map((p) => p.id))})`, formId, ...players.map((p) => p.id))).map((r) => r.player_id)
			: []
	);
	const waiting = players.filter((p) => !signed.has(p.id));
	// Each parent hears once per child; an adult player with a login hears about themself.
	const byUser = new Map<string, { id: string; name: string }[]>();
	for (const p of waiting) {
		const people = await guardianIdsForPlayer(p.id);
		const self = await get<{ id: string; birthdate: string }>('SELECT u.id, pl.birthdate FROM users u JOIN players pl ON pl.id = u.player_id WHERE u.player_id = ?', p.id);
		if (self && tierForAge(ageOn(self.birthdate)) === 'adult') people.push(self.id);
		for (const u of people) byUser.set(u, [...(byUser.get(u) ?? []), { id: p.id, name: p.first_name }]);
	}
	for (const [userId, kids] of byUser) {
		await notify([userId], {
			kind: 'form_reminder',
			title: tl('Please sign: {0}', [tl(f.title)]),
			body: tl('{0} still needs it. Tap to fill it in and sign.', [kids.map((k) => k.name).join(' & ')]),
			path: `/forms/${f.id}${kids.length === 1 ? `?player=${kids[0].id}` : ''}`
		});
	}
	let posted = false;
	if (input.chat === true && f.team_id && waiting.length) {
		const room =
			(await get<{ id: string }>("SELECT id FROM channels WHERE team_id = ? AND kind = 'parents'", f.team_id)) ??
			(await get<{ id: string }>("SELECT id FROM channels WHERE team_id = ? AND kind = 'team'", f.team_id));
		if (room) {
			const text = t('Reminder: please fill in and sign “{0}” for {1}. {2}', [t(f.title), waiting.map((p) => p.first_name).join(', '), `${origin}/forms/${f.id}`]);
			// Club directors and schedulers aren't in the team's rooms: post it as a staff notice instead of failing
			// after families were already reminded (a retry would remind them twice).
			try {
				await sendMessage(user, room.id, text);
			} catch {
				await postStaffNotice(room.id, user.name, text);
			}
			posted = true;
		}
	}
	return { players: waiting.length, people: byUser.size, posted };
}

/** Who has and hasn't filled a form in (staff and organizers). Medical answers only for that team's staff. */
export async function formStatus(user: SessionUser, formId: string): Promise<FormStatus> {
	const f = await get<FormRow>(`${FORM_SELECT} WHERE f.id = ?`, formId);
	if (!f) throw notFound('Form not found');
	if (!(await canManageForm(user, f))) throw forbidden();
	const players = await playersFor(f);
	const responses = players.length
		? await all<{ id: string; player_id: string; answers: string; signed_name: string; signer: string | null; signed_at: string; record_hash: string | null; tsa_time: string | null }>(
				`SELECT r.id, r.player_id, r.answers, r.signed_name, r.signed_at, r.record_hash, r.tsa_time, u.name signer FROM form_responses r LEFT JOIN users u ON u.id = r.signed_by
				 WHERE r.form_id = ? AND r.superseded_at IS NULL AND r.player_id IN (${inList(players.map((p) => p.id))})`,
				formId,
				...players.map((p) => p.id)
			)
		: [];
	const showAnswers = f.kind !== 'medical' || !!f.team_id;
	return {
		form: await toForm(user, f),
		players: players.map((p) => {
			const r = responses.find((x) => x.player_id === p.id);
			const response: FormResponse | null = r
				? { id: r.id, formId, playerId: p.id, playerName: `${p.first_name} ${p.last_name}`, answers: showAnswers ? JSON.parse(r.answers) : {}, signedName: r.signed_name, signedBy: r.signer, signedAt: r.signed_at, sealed: !!r.record_hash, timestampedAt: r.tsa_time }
				: null;
			return { playerId: p.id, name: `${p.first_name} ${p.last_name}`, response };
		})
	};
}

/** Medical info for one player on a team, for the coach at a game. */
export async function playerMedical(user: SessionUser, teamId: string, playerId: string) {
	if (!(await canManageSchedule(user, teamId)) && !(await canRsvpFor(user, playerId))) throw forbidden();
	return all<{ title: string; answers: string; signed_at: string }>(
		`SELECT f.title, r.answers, r.signed_at FROM form_responses r JOIN forms f ON f.id = r.form_id WHERE r.player_id = ? AND r.superseded_at IS NULL AND f.kind = 'medical' AND f.archived_at IS NULL AND (f.team_id = ? OR f.team_id IS NULL)`,
		playerId,
		teamId
	);
}

// ---------- Eligibility ----------

export async function setEligibility(user: SessionUser, divisionId: string, input: { bornAfter?: unknown; bornBefore?: unknown }) {
	const d = await get<{ org_id: string }>('SELECT l.org_id FROM divisions d JOIN leagues l ON l.id = d.league_id WHERE d.id = ?', divisionId);
	if (!d) throw notFound('Division not found');
	if (!(await orgRoles(user.id, d.org_id)).some((r) => r === 'admin' || r === 'scheduler')) throw forbidden();
	const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
	await run('UPDATE divisions SET born_after = ?, born_before = ? WHERE id = ?', date(input.bornAfter), date(input.bornBefore), divisionId);
}

/** Players on a team who are outside the division's birthdate window. */
export async function eligibility(divisionId: string, teamId: string): Promise<Eligibility> {
	const d = await get<{ born_after: string | null; born_before: string | null }>('SELECT born_after, born_before FROM divisions WHERE id = ?', divisionId);
	if (!d) throw notFound('Division not found');
	const roster = await all<{ id: string; first_name: string; last_name: string; birthdate: string }>(
		'SELECT p.id, p.first_name, p.last_name, p.birthdate FROM roster r JOIN players p ON p.id = r.player_id WHERE r.team_id = ?',
		teamId
	);
	return {
		bornAfter: d.born_after,
		bornBefore: d.born_before,
		ineligible: roster
			.filter((p) => (d.born_after && p.birthdate < d.born_after) || (d.born_before && p.birthdate > d.born_before))
			.map((p) => ({ playerId: p.id, name: `${p.first_name} ${p.last_name}`, birthdate: p.birthdate }))
	};
}

/** Can this one player play in this division? */
export async function playerEligible(divisionId: string, birthdate: string) {
	const d = await get<{ born_after: string | null; born_before: string | null }>('SELECT born_after, born_before FROM divisions WHERE id = ?', divisionId);
	return !d || !((d.born_after && birthdate < d.born_after) || (d.born_before && birthdate > d.born_before));
}
