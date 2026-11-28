/**
 * The roster sheet a coach hands to another school, team or league for
 * scorekeeping: jersey numbers, names and positions, plus whatever private
 * details the coach picks. Private details only appear for players who
 * shared them with this team.
 */
import { all, get } from './db.ts';
import type { SessionUser } from './auth.ts';
import { badRequest } from './errors.ts';
import { ageOn } from './policy.ts';
import { rosterProfiles, sharedPhoto } from './profiles.ts';
import { Pdf } from './pdf.ts';
import { requestLocale } from './locale.ts';
import { translate } from '../i18n/core.ts';

// The PDF's built-in fonts cover Latin text, so Chinese readers get it in English.
const L = (key: string, args: unknown[] = []) => translate(requestLocale() === 'es' ? 'es' : 'en', key, args);
import { sport } from '../sports.ts';

export const ROSTER_FIELDS = ['photo', 'position', 'birthdate', 'school', 'grad', 'gpa', 'email', 'phone'] as const;
export type RosterField = (typeof ROSTER_FIELDS)[number];

const INK: [number, number, number] = [17, 24, 39];
const MUTED: [number, number, number] = [107, 114, 128];
const RULE: [number, number, number] = [229, 231, 235];
const BAND: [number, number, number] = [243, 244, 246];

const gradLabel = (d: string | null) => {
	if (!d) return '';
	const [y, m] = d.split('-').map(Number);
	return m ? new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : String(y);
};
const dob = (d: string) => { const [y, m, day] = d.split('-').map(Number); return `${m}/${day}/${y}`; };

export function parseFields(v: string | null): RosterField[] {
	if (!v) return ['position'];
	const want = v.split(',').map((s) => s.trim()).filter(Boolean);
	const bad = want.find((f) => !(ROSTER_FIELDS as readonly string[]).includes(f));
	if (bad) throw badRequest(`Unknown field ${bad}. Use ${ROSTER_FIELDS.join(', ')}`);
	return ROSTER_FIELDS.filter((f) => want.includes(f));
}

export async function rosterPdf(user: SessionUser, teamId: string, fields: RosterField[], opts: { note?: string | null } = {}) {
	const rows = await rosterProfiles(user, teamId); // staff only
	const team = (await get<{ name: string; sport: string; season: string; age_group: string | null; color: string; club: string | null }>(
		'SELECT t.name, t.sport, t.season, t.age_group, t.color, c.name club FROM teams t LEFT JOIN clubs c ON c.id = t.club_id WHERE t.id = ?',
		teamId
	))!;
	const staff = await all<{ name: string; role: string; phone: string | null }>(
		'SELECT u.name, s.role, u.phone FROM team_staff s JOIN users u ON u.id = s.user_id WHERE s.team_id = ? ORDER BY s.role, u.name',
		teamId
	);

	// Columns after the jersey and name, with fixed widths; the name takes what's left.
	const contact = fields.includes('email') || fields.includes('phone');
	const cols: { key: RosterField | 'contact'; label: string; w: number; align?: 'right' }[] = [];
	if (fields.includes('position')) cols.push({ key: 'position', label: L('Position'), w: 72 });
	if (fields.includes('birthdate')) cols.push({ key: 'birthdate', label: L('Born'), w: 74 });
	if (fields.includes('school')) cols.push({ key: 'school', label: L('School'), w: 120 });
	if (fields.includes('grad')) cols.push({ key: 'grad', label: L('Grad'), w: 56 });
	if (fields.includes('gpa')) cols.push({ key: 'gpa', label: 'GPA', w: 40, align: 'right' });
	if (contact) cols.push({ key: 'contact', label: fields.includes('email') && fields.includes('phone') ? L('Email / phone') : fields.includes('email') ? L('Email') : L('Phone'), w: 160 });
	const fixed = cols.reduce((sum, c) => sum + c.w, 0);
	const photos = fields.includes('photo');
	// Lots of columns: turn the page sideways so names keep their room.
	const pdf = new Pdf({ landscape: fixed > 300 });
	const M = 40;
	const right = pdf.width - M;
	const twoLines = contact && fields.includes('email') && fields.includes('phone');
	const rowH = photos ? 40 : twoLines ? 30 : 22;
	const jerseyW = 34;
	const photoW = photos ? rowH - 6 + 10 : 0;
	const nameW = Math.max(120, right - M - jerseyW - photoW - fixed);

	const header = (first: boolean) => {
		let y = M;
		if (first) {
			pdf.rect(M, y, 6, 44, hex(team.color));
			pdf.text(team.name, M + 16, y + 20, { size: 20, font: 'bold' });
			const sub = [sport(team.sport).label, team.age_group, team.season, team.club].filter(Boolean).join(' · ');
			pdf.text(sub, M + 16, y + 38, { size: 10, color: MUTED });
			pdf.text(L('Roster'), right, y + 20, { size: 11, font: 'bold', align: 'right', color: MUTED });
			pdf.text(new Date().toLocaleDateString(requestLocale() === 'es' ? 'es' : 'en-US', { month: 'long', day: 'numeric', year: 'numeric' }), right, y + 38, { size: 9, align: 'right', color: MUTED });
			y += 62;
			if (staff.length) {
				const line = staff.map((s) => `${s.role === 'coach' ? L('Coach') : L('Manager')} ${s.name}${s.phone ? ` ${s.phone}` : ''}`).join('   ·   ');
				pdf.text(line, M, y, { size: 9, color: INK, maxWidth: right - M });
				y += 14;
			}
			if (opts.note) {
				pdf.text(opts.note, M, y, { size: 9, color: MUTED, maxWidth: right - M });
				y += 14;
			}
			y += 6;
		} else {
			pdf.text(L('{0} · Roster (continued)', [team.name]), M, y + 10, { size: 10, font: 'bold', color: MUTED });
			y += 24;
		}
		pdf.rect(M, y, right - M, 18, BAND);
		let x = M + 6;
		pdf.text('#', x, y + 12.5, { size: 8, font: 'bold', color: MUTED });
		x = M + jerseyW + photoW;
		pdf.text(L('Name').toUpperCase(), x, y + 12.5, { size: 8, font: 'bold', color: MUTED });
		x += nameW;
		for (const c of cols) {
			pdf.text(c.label.toUpperCase(), c.align === 'right' ? x + c.w - 6 : x, y + 12.5, { size: 8, font: 'bold', color: MUTED, align: c.align ?? 'left' });
			x += c.w;
		}
		return y + 18;
	};

	let y = header(true);
	const bottom = pdf.height - M - 20;
	for (const r of rows) {
		if (y + rowH > bottom) {
			pdf.addPage();
			y = header(false);
		}
		const mid = y + rowH / 2 + 3.5;
		pdf.text(r.jersey ?? '', M + 6, mid, { size: photos ? 14 : 11, font: 'bold' });
		if (photos) {
			const img = r.shared ? await sharedPhoto(teamId, r.playerId) : null;
			const px = M + jerseyW;
			if (!img || !pdf.image(img, px, y + 3, rowH - 6, rowH - 6)) {
				pdf.rect(px, y + 3, rowH - 6, rowH - 6, BAND);
				pdf.text(`${r.firstName.charAt(0)}${r.lastName.charAt(0)}`, px + (rowH - 6) / 2, y + rowH / 2 + 3.5, { size: 10, font: 'bold', color: MUTED, align: 'center' });
			}
		}
		let x = M + jerseyW + photoW;
		pdf.text(`${r.firstName} ${r.lastName}`, x, mid, { size: 10.5, font: 'bold', maxWidth: nameW - 8 });
		x += nameW;
		for (const c of cols) {
			if (c.key === 'contact') {
				const lines = [fields.includes('email') ? r.email : null, fields.includes('phone') ? r.phone : null].filter((l): l is string => !!l);
				lines.forEach((l, i) => pdf.text(l, x, lines.length === 2 ? mid - 5.5 + i * 11 : mid, { size: 9, color: INK, maxWidth: c.w - 8 }));
			} else {
				const v =
					c.key === 'position' ? r.position ?? ''
					: c.key === 'birthdate' ? `${dob(r.birthdate)} (${ageOn(r.birthdate)})`
					: c.key === 'school' ? r.school ?? ''
					: c.key === 'grad' ? gradLabel(r.gradDate)
					: c.key === 'gpa' ? (r.gpa != null ? r.gpa.toFixed(2) : '')
					: '';
				pdf.text(v, c.align === 'right' ? x + c.w - 6 : x, mid, { size: 9, color: INK, maxWidth: c.w - 8, align: c.align ?? 'left' });
			}
			x += c.w;
		}
		y += rowH;
		pdf.line(M, y, right, y, RULE);
	}
	if (!rows.length) pdf.text(L('No players on the roster yet.'), M, y + 20, { size: 10, color: MUTED });

	const privateCols = fields.some((f) => f !== 'position' && f !== 'birthdate');
	const pages = pdf.pageCount;
	const footer = `${rows.length === 1 ? L('1 player') : L('{0} players', [rows.length])}${privateCols ? ` · ${L('Details appear only for players who chose to share them with the team')}` : ''} · Somos Sports`;
	// Footer on the last page only (we don't revisit earlier pages).
	pdf.text(pages > 1 ? `${footer} · ${L('{0} pages', [pages])}` : footer, M, pdf.height - M + 4, { size: 8, color: MUTED, maxWidth: right - M });
	return { bytes: pdf.toBuffer({ title: `${team.name} roster` }), filename: `${team.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-')}-roster.pdf` };
}

function hex(c: string): [number, number, number] {
	const m = /^#?([0-9a-f]{6})$/i.exec(c);
	if (!m) return INK;
	const v = parseInt(m[1], 16);
	return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
