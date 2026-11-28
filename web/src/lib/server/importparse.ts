/**
 * Reading uploaded files without AI: spreadsheets (CSV, TSV, Excel) and calendars (.ics).
 * A spreadsheet becomes a roster or a schedule when its column headings say so; anything
 * else is left for Claude (if it's simple and within budget) or for Somos Sports staff.
 */
import ExcelJS from 'exceljs';
import type { EventType, ImportKind, ImportProposal, RosterRow, ScheduleRow } from '../types.ts';

export type Table = string[][];

const ext = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

/** A rough kind from the name alone, before anything reads the file. */
export function kindFromName(name: string): ImportKind {
	const n = name.toLowerCase();
	if (/roster|players|team ?list|athletes/.test(n)) return 'roster';
	if (/schedule|calendar|games|fixtures|\.ics$/.test(n)) return 'schedule';
	if (/waiver|medical|consent|form|release|physical/.test(n)) return 'form';
	if (/contact|parents|families|emails|phone/.test(n)) return 'contacts';
	if (/dues|payment|fees|balance|invoice/.test(n)) return 'payments';
	return 'other';
}

export function isSpreadsheet(name: string, type: string) {
	return ['csv', 'tsv', 'xlsx', 'txt'].includes(ext(name)) || type === 'text/csv';
}

/** Text a person (or Claude) can read: the file itself, or an Excel sheet turned into CSV. */
export async function textOf(bytes: Buffer, name: string): Promise<string | null> {
	const e = ext(name);
	if (e === 'xlsx') return toCsv(await readXlsx(bytes));
	if (['csv', 'tsv', 'txt', 'ics', 'md', 'json', 'rtf'].includes(e)) return bytes.toString('utf8');
	return null;
}

export function toCsv(t: Table) {
	return t.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
}

/** CSV or TSV text to rows, handling quotes and quoted line breaks. */
export function parseDelimited(text: string): Table {
	const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
	const delim = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? '\t' : firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
	const rows: Table = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c === '"' && text[i + 1] === '"') {
				cell += '"';
				i++;
			} else if (c === '"') quoted = false;
			else cell += c;
		} else if (c === '"' && cell === '') quoted = true;
		else if (c === delim) {
			row.push(cell.trim());
			cell = '';
		} else if (c === '\n' || c === '\r') {
			if (c === '\r' && text[i + 1] === '\n') i++;
			row.push(cell.trim());
			if (row.some((x) => x)) rows.push(row);
			row = [];
			cell = '';
		} else cell += c;
	}
	row.push(cell.trim());
	if (row.some((x) => x)) rows.push(row);
	return rows;
}

async function readXlsx(bytes: Buffer): Promise<Table> {
	const wb = new ExcelJS.Workbook();
	await wb.xlsx.load(bytes as unknown as ArrayBuffer);
	const sheet = wb.worksheets[0];
	if (!sheet) return [];
	const rows: Table = [];
	sheet.eachRow({ includeEmpty: false }, (r) => {
		const values: string[] = [];
		r.eachCell({ includeEmpty: true }, (cell, col) => {
			const v = cell.value as unknown;
			let s = '';
			if (v instanceof Date) s = v.toISOString().slice(0, 10);
			else if (v && typeof v === 'object' && 'text' in (v as object)) s = String((v as { text: unknown }).text);
			else if (v && typeof v === 'object' && 'result' in (v as object)) s = String((v as { result: unknown }).result ?? '');
			else if (v !== null && v !== undefined) s = String(v);
			values[col - 1] = s.trim();
		});
		rows.push(Array.from(values, (x) => x ?? ''));
	});
	return rows;
}

export async function readTable(bytes: Buffer, name: string): Promise<Table> {
	if (ext(name) === 'xlsx') return readXlsx(bytes);
	return parseDelimited(bytes.toString('utf8'));
}

// ---------- Dates and times ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** "3/14/2015", "2015-03-14", "March 14, 2015", "14 Mar 2015" → 2015-03-14 (US month-first for slashes). */
export function normDate(s: string | null | undefined, defaultYear?: number): string | null {
	if (!s) return null;
	const t = s.trim();
	let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
	if (m) return valid(+m[1], +m[2], +m[3]);
	m = t.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
	if (m) {
		let y = m[3] ? +m[3] : defaultYear;
		if (!y) return null;
		if (y < 100) y += y > 50 ? 1900 : 2000;
		return valid(y, +m[1], +m[2]);
	}
	m = t.match(/^(?:[a-z]+,?\s+)?([a-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?/i);
	if (m && MONTHS.includes(m[1].slice(0, 3).toLowerCase())) return valid(m[3] ? +m[3] : defaultYear ?? 0, MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]);
	m = t.match(/^(\d{1,2})\s+([a-z]{3,})\.?\s+(\d{4})/i);
	if (m && MONTHS.includes(m[2].slice(0, 3).toLowerCase())) return valid(+m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]);
	if (/^\d{5}$/.test(t)) {
		// Excel serial date.
		const d = new Date(Date.UTC(1899, 11, 30) + Number(t) * 86400000);
		return d.toISOString().slice(0, 10);
	}
	return null;
}

function valid(y: number, mo: number, d: number) {
	if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
	const date = new Date(Date.UTC(y, mo - 1, d));
	return date.getUTCMonth() === mo - 1 ? `${y}-${pad(mo)}-${pad(d)}` : null;
}

/** "6:30 PM", "18:30", "6pm" → 18:30. */
export function normTime(s: string | null | undefined): string | null {
	if (!s) return null;
	const m = s.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?m?\.?$/i);
	if (!m) return null;
	let h = +m[1];
	const min = m[2] ? +m[2] : 0;
	if (m[3]) {
		const pm = m[3].toLowerCase() === 'p';
		if (h === 12) h = pm ? 12 : 0;
		else if (pm) h += 12;
	}
	if (h > 23 || min > 59) return null;
	return `${pad(h)}:${pad(min)}`;
}

/** A local date and time in a time zone → UTC ISO. */
export function zonedToUtc(date: string, time: string, timeZone: string): string {
	const [y, mo, d] = date.split('-').map(Number);
	const [h, mi] = time.split(':').map(Number);
	const guess = Date.UTC(y, mo - 1, d, h, mi);
	// How far the zone is from UTC at that moment, then correct once (handles DST edges well enough).
	const offset = (t: number) => {
		const parts = Object.fromEntries(
			new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
				.formatToParts(new Date(t))
				.filter((p) => p.type !== 'literal')
				.map((p) => [p.type, +p.value])
		);
		return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - t;
	};
	let t = guess - offset(guess);
	t = guess - offset(t);
	return new Date(t).toISOString();
}

/** UTC → local date and time in a zone. */
export function utcToZoned(iso: string, timeZone: string): { date: string; time: string } {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
			.formatToParts(new Date(iso))
			.filter((p) => p.type !== 'literal')
			.map((p) => [p.type, p.value])
	);
	return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

// ---------- Rosters and schedules from column headings ----------

const norm = (h: string) => h.toLowerCase().replace(/[^a-z#]/g, '');
const find = (headers: string[], ...names: RegExp[]) => headers.findIndex((h) => names.some((n) => n.test(norm(h))));

function headerRow(t: Table) {
	// The first row with at least two cells that look like headings (some exports have a title row first).
	for (let i = 0; i < Math.min(5, t.length); i++) if (t[i].filter((c) => /[a-z]/i.test(c) && c.length < 40).length >= 2) return i;
	return 0;
}

export function rosterFromTable(t: Table): RosterRow[] | null {
	if (t.length < 2) return null;
	const hi = headerRow(t);
	const h = t[hi];
	const first = find(h, /^(player)?first(name)?$/, /^firstname/, /^given/);
	const last = find(h, /^(player)?last(name)?$/, /^lastname/, /^surname/, /^family(name)?$/);
	const full = find(h, /^(player|athlete|child|kid)?(full)?name$/, /^player$/, /^athlete$/);
	const dob = find(h, /dob/, /birth/, /^bday$/);
	const jersey = find(h, /jersey/, /^#$/, /^no$/, /^number$/, /^uniform/);
	const position = find(h, /^pos(ition)?$/);
	const gName = find(h, /^(parent|guardian|mom|dad|mother|father|contact)(1)?(name)?$/, /^(parent|guardian)(1)?(full)?name$/);
	const gEmail = find(h, /^(parent|guardian|contact)?(1)?e?-?mail/, /email/);
	const gPhone = find(h, /phone/, /mobile/, /cell/);
	if (first < 0 && full < 0) return null;
	// Must look like people: a birthdate, jersey, or guardian column next to the names.
	if ([dob, jersey, gName, gEmail, gPhone, last].every((x) => x < 0)) return null;
	const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() || null : null);
	const rows: RosterRow[] = [];
	for (const r of t.slice(hi + 1)) {
		let fn = cell(r, first);
		let ln = cell(r, last);
		if (!fn && full >= 0) {
			const name = cell(r, full) ?? '';
			if (name.includes(',')) [ln, fn] = name.split(',').map((x) => x.trim());
			else {
				const parts = name.split(/\s+/);
				fn = parts[0] ?? null;
				ln = parts.slice(1).join(' ') || ln;
			}
		}
		if (!fn) continue;
		const email = cell(r, gEmail);
		rows.push({
			firstName: fn,
			lastName: ln ?? '',
			birthdate: normDate(cell(r, dob)),
			jersey: cell(r, jersey)?.replace(/^#/, '') ?? null,
			position: cell(r, position),
			guardianName: cell(r, gName),
			guardianEmail: email && /@/.test(email) ? email.toLowerCase() : null,
			guardianPhone: cell(r, gPhone)
		});
	}
	return rows.length ? rows : null;
}

function eventType(s: string | null): EventType {
	const t = (s ?? '').toLowerCase();
	if (/practice|training|session/.test(t)) return 'practice';
	if (/tournament|cup|classic|showcase|invitational/.test(t)) return 'tournament';
	if (/game|match|vs|@|scrimmage|league/.test(t)) return 'game';
	return 'event';
}

export function scheduleFromTable(t: Table): ScheduleRow[] | null {
	if (t.length < 2) return null;
	const hi = headerRow(t);
	const h = t[hi];
	const date = find(h, /^date$/, /date/, /^day$/, /^when$/);
	const start = find(h, /^(start)?time$/, /^start/, /kickoff/, /^time/);
	const end = find(h, /^end/, /finish/);
	const opp = find(h, /opponent/, /^vs/, /^against$/, /^team$/, /^away(team)?$/);
	const loc = find(h, /location/, /venue/, /field/, /^where$/, /park/, /gym/);
	const addr = find(h, /address/);
	const type = find(h, /^type$/, /^event(type)?$/, /^kind$/, /^category$/);
	const title = find(h, /^(title|name|event|description|summary)$/);
	const ha = find(h, /home\/?away/, /^ha$/, /^side$/);
	const notes = find(h, /notes?/, /comments?/);
	if (date < 0) return null;
	if (start < 0 && opp < 0 && loc < 0) return null;
	const year = new Date().getFullYear();
	const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() || null : null);
	const rows: ScheduleRow[] = [];
	for (const r of t.slice(hi + 1)) {
		const raw = cell(r, date);
		// "Sat 3/14 6:30pm" in one cell.
		const dt = raw?.match(/^(.*?)\s+(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)$/i);
		const d = normDate(dt ? dt[1].replace(/^[a-z]+\s+/i, '') : raw?.replace(/^[a-z]{3,9},?\s+(?=\d)/i, ''), year);
		if (!d) continue;
		const s = normTime(cell(r, start) ?? dt?.[2] ?? null) ?? '00:00';
		let opponent = cell(r, opp);
		let homeAway: ScheduleRow['homeAway'] = null;
		const side = (cell(r, ha) ?? '').toLowerCase();
		if (/^h/.test(side)) homeAway = 'home';
		else if (/^a/.test(side)) homeAway = 'away';
		if (opponent && /^@\s*/.test(opponent)) {
			homeAway = 'away';
			opponent = opponent.replace(/^@\s*/, '');
		} else if (opponent && /^vs\.?\s+/i.test(opponent)) {
			homeAway ??= 'home';
			opponent = opponent.replace(/^vs\.?\s+/i, '');
		}
		const titleText = cell(r, title);
		const kind = eventType(cell(r, type) ?? titleText ?? (opponent ? 'game' : null));
		rows.push({
			type: opponent && kind === 'event' ? 'game' : kind,
			title: titleText,
			opponent,
			homeAway,
			date: d,
			start: s,
			end: normTime(cell(r, end)),
			locationName: cell(r, loc),
			address: cell(r, addr),
			notes: cell(r, notes)
		});
	}
	return rows.length ? rows : null;
}

// ---------- Calendars (.ics) ----------

export function scheduleFromIcs(text: string, timeZone: string): ScheduleRow[] | null {
	const unfolded = text.replace(/\r?\n[ \t]/g, '');
	const events: ScheduleRow[] = [];
	for (const block of unfolded.split('BEGIN:VEVENT').slice(1)) {
		const body = block.split('END:VEVENT')[0];
		const prop = (name: string) => {
			const m = body.match(new RegExp(`^${name}(;[^:\\n]*)?:(.*)$`, 'm'));
			return m ? { params: m[1] ?? '', value: m[2].trim().replace(/\\n/g, '\n').replace(/\\([,;\\])/g, '$1') } : null;
		};
		const when = (p: ReturnType<typeof prop>) => {
			if (!p) return null;
			const m = p.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
			if (!m) return null;
			if (!m[4]) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: '00:00' };
			if (m[7]) return utcToZoned(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z`, timeZone);
			const tz = p.params.match(/TZID=([^;:]+)/)?.[1];
			if (tz && tz !== timeZone) {
				try {
					return utcToZoned(zonedToUtc(`${m[1]}-${m[2]}-${m[3]}`, `${m[4]}:${m[5]}`, tz), timeZone);
				} catch {
					/* unknown zone: take the time as written */
				}
			}
			return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` };
		};
		const start = when(prop('DTSTART'));
		if (!start) continue;
		const end = when(prop('DTEND'));
		const summary = prop('SUMMARY')?.value ?? null;
		const vs = summary?.match(/\b(?:vs\.?|v\.?|@|at)\s+(.+)$/i);
		events.push({
			type: eventType(summary),
			title: summary,
			opponent: vs ? vs[1].trim() : null,
			homeAway: summary && /\s@\s|\bat\s/i.test(summary) ? 'away' : vs ? 'home' : null,
			date: start.date,
			start: start.time,
			end: end && end.date === start.date ? end.time : null,
			locationName: prop('LOCATION')?.value ?? null,
			address: null,
			notes: prop('DESCRIPTION')?.value?.slice(0, 500) ?? null
		});
	}
	return events.length ? events : null;
}

/** Everything we can read without AI. Null when it needs Claude or a person. */
export async function readWithoutAi(bytes: Buffer, name: string, type: string, timeZone: string): Promise<ImportProposal | null> {
	const e = ext(name);
	if (e === 'ics' || type === 'text/calendar') {
		const events = scheduleFromIcs(bytes.toString('utf8'), timeZone);
		return events ? { kind: 'schedule', events } : null;
	}
	if (!isSpreadsheet(name, type)) return null;
	let table: Table;
	try {
		table = await readTable(bytes, name);
	} catch {
		return null;
	}
	const roster = rosterFromTable(table);
	const schedule = scheduleFromTable(table);
	// Prefer what the file name says when both fit.
	if (roster && schedule) return kindFromName(name) === 'schedule' ? { kind: 'schedule', events: schedule } : { kind: 'roster', rows: roster };
	if (roster) return { kind: 'roster', rows: roster };
	if (schedule) return { kind: 'schedule', events: schedule };
	return null;
}
