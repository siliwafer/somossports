/**
 * A signed form as a PDF: the document as the signer saw it, with their
 * answers set right into the text (sized to what they wrote, never a row of
 * blanks), the signature, and a certificate page with the evidence: who,
 * when, from where, the record's hash and its public timestamp.
 *
 * Built from the sealed record, not the form as it is now. The PDF's fonts
 * cover Latin text; a record signed in Chinese prints the English original
 * (which the record also keeps) and says so.
 */
import { get } from './db.ts';
import type { SessionUser } from './auth.ts';
import { forbidden, notFound } from './errors.ts';
import { canManageSchedule, canRsvpFor } from './policy.ts';
import { orgRoles } from './orgs.ts';
import { Pdf, textWidth } from './pdf.ts';
import { checkSeal, verifyCode } from './seal.ts';
import { translate, dateLocaleFor, isLocale, type Locale } from '../i18n/core.ts';
import { answerText, isAuto, parseDoc, questions, type AutoId } from '../formdoc.ts';
import type { FormField } from '../types.ts';

type Color = [number, number, number];
const INK: Color = [17, 24, 39];
const MUTED: Color = [107, 114, 128];
const RULE: Color = [229, 231, 235];
const BRAND: Color = [37, 99, 235];
const FILL: Color = [239, 246, 255];

/** The sealed payload (seal.ts); older signatures are rebuilt into the same shape. */
export interface SignedRecord {
	record: string;
	seq?: number;
	form: { id: string; version: number; kind: string; title: string; body: string | null; fields: FormField[]; from: string };
	original?: { title: string; body: string | null; fields: FormField[] };
	locale: string;
	player: { id: string; name: string; birthdate: string | null };
	auto: Partial<Record<AutoId, string>>;
	answers: Record<string, string>;
	signature: { name: string; method: string; userId: string | null; account?: string | null };
	consent: string | null;
	signedAt: string;
	ip: string | null;
	userAgent: string | null;
}

interface Row {
	id: string;
	form_id: string;
	player_id: string | null;
	player_name: string | null;
	answers: string;
	signed_name: string;
	signed_by: string | null;
	signed_at: string;
	seq: number | null;
	sealed: string | null;
	prev_hash: string | null;
	record_hash: string | null;
	tsa_token: string | null;
	tsa_url: string | null;
	superseded_at: string | null;
	team_id: string | null;
	org_id: string | null;
	kind: string;
	title: string;
	body: string | null;
	fields: string;
	version: number;
	from_name: string;
}

/** Staff of the form, or the family it was signed for. League medical answers stay with the family. */
async function loadForCopy(user: SessionUser, responseId: string) {
	const r = await get<Row>(
		`SELECT r.*, f.team_id, f.org_id, f.kind, f.title, f.body, f.fields, f.version, COALESCE(t.name, l.name, '') from_name
		 FROM form_responses r JOIN forms f ON f.id = r.form_id LEFT JOIN teams t ON t.id = f.team_id LEFT JOIN leagues l ON l.id = f.league_id WHERE r.id = ?`,
		responseId
	);
	if (!r) throw notFound('Signed form not found');
	const family = r.signed_by === user.id || (!!r.player_id && (await canRsvpFor(user, r.player_id)));
	const staff = r.team_id ? await canManageSchedule(user, r.team_id) : !!r.org_id && (await orgRoles(user.id, r.org_id)).includes('admin');
	if (!family && !(staff && (r.kind !== 'medical' || r.team_id))) throw r.player_id && !staff ? notFound('Signed form not found') : forbidden();
	return r;
}

function recordOf(r: Row): SignedRecord {
	if (r.sealed) return JSON.parse(r.sealed) as SignedRecord;
	// Signed before sealed records: rebuild from the form as it is (it can't change once signed).
	return {
		record: r.id,
		form: { id: r.form_id, version: Number(r.version ?? 1), kind: r.kind, title: r.title, body: r.body, fields: JSON.parse(r.fields), from: r.from_name },
		locale: 'en',
		player: { id: r.player_id ?? '', name: r.player_name ?? '', birthdate: null },
		auto: { player: r.player_name ?? '', signer: r.signed_name, date: r.signed_at.slice(0, 10) },
		answers: JSON.parse(r.answers),
		signature: { name: r.signed_name, method: 'typed', userId: r.signed_by },
		consent: null,
		signedAt: r.signed_at,
		ip: null,
		userAgent: null
	};
}

// ---------- Layout ----------

type Run = { text: string; bold?: boolean; field?: boolean; color?: Color };

class Writer {
	y: number;
	readonly left = 60;
	readonly right: number;
	readonly pdf: Pdf;
	readonly footer: (page: number) => void;
	constructor(pdf: Pdf, footer: (page: number) => void) {
		this.pdf = pdf;
		this.footer = footer;
		this.y = 60;
		this.right = pdf.width - 60;
	}
	get width() {
		return this.right - this.left;
	}
	need(h: number) {
		if (this.y + h > this.pdf.height - 70) {
			this.footer(this.pdf.pageCount);
			this.pdf.addPage();
			this.y = 60;
		}
	}
	/** Wrapped text with mixed runs; filled-in answers get a tint and a rule under them. */
	flow(runs: Run[], opts: { size?: number; indent?: number; leading?: number } = {}) {
		const size = opts.size ?? 10.5;
		const leading = opts.leading ?? size * 1.5;
		const x0 = this.left + (opts.indent ?? 0);
		const max = this.right - x0;
		// Words keep their run's style; a field's answer stays together where it can.
		type Word = { text: string; run: Run; space: boolean };
		const words: Word[] = [];
		for (const run of runs) {
			const pieces = run.text.split(/(\s+)/).filter(Boolean);
			for (const p of pieces) {
				if (/^\s+$/.test(p)) {
					if (words.length) words[words.length - 1].space = true;
				} else words.push({ text: p, run, space: false });
			}
		}
		const font = (w: Word) => (w.run.bold || w.run.field ? 'bold' : 'regular') as 'bold' | 'regular';
		const spaceW = textWidth(' ', size);
		let line: Word[] = [];
		let lineW = 0;
		const emit = () => {
			this.need(leading);
			let x = x0;
			const base = this.y + size;
			// Draw a line as segments of one style, so copied text reads naturally and an answer is one box.
			let i = 0;
			while (i < line.length) {
				const first = line[i];
				let text = first.text;
				let j = i + 1;
				while (j < line.length && line[j].run === first.run && line[j - 1].space) {
					text += ` ${line[j].text}`;
					j++;
				}
				const tw = textWidth(text, size, font(first));
				// An answer's tint reaches a little past its text without pushing the punctuation after it away.
				const pad = first.run.field ? 1 : 0;
				if (first.run.field) {
					this.pdf.rect(x - 0.5, base - size * 0.82, tw + 3, size * 1.12, FILL);
					this.pdf.line(x - 0.5, base + 2.2, x + tw + 2.5, base + 2.2, BRAND, 0.6);
				}
				this.pdf.text(text, x + pad, base, { size, font: font(first), color: first.run.field ? INK : (first.run.color ?? INK) });
				x += tw + pad * 2 + (line[j - 1].space ? spaceW : 0);
				i = j;
			}
			this.y += leading;
			line = [];
			lineW = 0;
		};
		for (const w of words) {
			let ww = textWidth(w.text, size, font(w));
			// A single word wider than the line: break it by characters.
			if (ww > max) {
				let rest = w.text;
				while (rest) {
					let n = rest.length;
					while (n > 1 && textWidth(rest.slice(0, n), size, font(w)) > max - lineW) n--;
					if (lineW > 0 && n <= 1) {
						emit();
						continue;
					}
					line.push({ ...w, text: rest.slice(0, n), space: false });
					lineW += textWidth(rest.slice(0, n), size, font(w));
					rest = rest.slice(n);
					if (rest) emit();
				}
				if (w.space) {
					line[line.length - 1].space = true;
					lineW += spaceW;
				}
				continue;
			}
			if (line.length && lineW + ww > max) emit();
			line.push(w);
			lineW += ww + (w.space ? spaceW : 0) + (w.run.field ? 2 : 0);
		}
		if (line.length) emit();
	}
	gap(h: number) {
		this.y += h;
	}
	rule(color: Color = RULE) {
		this.need(8);
		this.pdf.line(this.left, this.y, this.right, this.y, color, 0.6);
		this.y += 8;
	}
}

export async function signedCopy(user: SessionUser, responseId: string, origin: string) {
	const r = await loadForCopy(user, responseId);
	const rec = recordOf(r);
	const check = r.sealed ? await checkSeal(r) : null;
	return { bytes: renderPdf(rec, { seq: r.seq, hash: r.record_hash, prev: r.prev_hash, check, superseded: r.superseded_at, origin }), filename: `${rec.form.title.replace(/[^\w -]+/g, '').trim() || 'Form'} - ${rec.player.name.replace(/[^\w -]+/g, '').trim()}.pdf` };
}

export function renderPdf(
	rec: SignedRecord,
	seal: { seq: number | null; hash: string | null; prev: string | null; check: Awaited<ReturnType<typeof checkSeal>>; superseded: string | null; origin: string }
) {
	const recLocale: Locale = isLocale(rec.locale) ? rec.locale : 'en';
	// Built-in fonts are Latin only: a Chinese record prints in English.
	const printLocale: Locale = recLocale === 'zh' ? 'en' : recLocale;
	const doc = recLocale === 'zh' && rec.original ? { ...rec.form, ...rec.original } : rec.form;
	const L = (key: string, args: unknown[] = []) => translate(printLocale, key, args);
	const dateFmt = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`).toLocaleDateString(dateLocaleFor(printLocale), { dateStyle: 'long', timeZone: 'UTC' }) : d);
	const stamp = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
	const verifyUrl = seal.hash ? `${seal.origin}/signed/${rec.record}?c=${verifyCode(seal.hash)}` : null;

	const pdf = new Pdf();
	const footer = (page: number) => {
		pdf.line(60, pdf.height - 46, pdf.width - 60, pdf.height - 46, RULE, 0.5);
		const left = seal.seq ? L('Sealed record #{0} · Check it at {1}', [seal.seq, verifyUrl]) : L('Signed in Somos Sports');
		pdf.text(left, 60, pdf.height - 32, { size: 7.5, color: MUTED, maxWidth: pdf.width - 170 });
		pdf.text(L('Page {0}', [page]), pdf.width - 60, pdf.height - 32, { size: 7.5, color: MUTED, align: 'right' });
	};
	const w = new Writer(pdf, footer);

	const fields = doc.fields as FormField[];
	const value = (id: string) => {
		if (isAuto(id)) {
			const v = rec.auto[id] ?? '';
			return id === 'birthdate' || id === 'date' ? (v ? dateFmt(v) : '') : v;
		}
		const f = fields.find((x) => x.id === id);
		const v = rec.answers[id];
		return f?.type === 'date' && v ? dateFmt(v) : answerText(f, v, L);
	};

	// Header
	w.flow([{ text: doc.from, color: MUTED }], { size: 9 });
	w.gap(2);
	w.flow([{ text: doc.title, bold: true }], { size: 18, leading: 24 });
	w.gap(4);
	w.rule(INK);
	if (seal.superseded) {
		w.flow([{ text: L('Replaced by a later signature on {0}. Kept as a record.', [stamp(seal.superseded)]), bold: true, color: [180, 83, 9] }], { size: 9 });
		w.gap(6);
	}
	if (recLocale === 'zh') {
		w.flow([{ text: L('Signed in Chinese. This copy prints the English original; the Chinese text the signer saw is kept in the sealed record.'), color: MUTED }], { size: 8.5 });
		w.gap(6);
	}

	// The document
	for (const b of parseDoc(doc.body, fields)) {
		const runs: Run[] = b.parts.map((p) => ('text' in p ? { text: p.text, bold: b.kind === 'h' } : { text: value(p.field) || '—', field: true }));
		if (b.kind === 'h') {
			w.need(30);
			w.gap(4);
			w.flow(runs, { size: 12.5, leading: 18 });
		} else if (b.kind === 'li') {
			w.need(16);
			pdf.text('•', w.left + 4, w.y + 10.5, { size: 10.5 });
			w.flow(runs, { indent: 16 });
		} else {
			w.flow(runs);
			w.gap(6);
		}
	}

	// Questions asked after the text
	const asked = questions(doc.body, fields);
	if (asked.length) {
		w.gap(6);
		for (const f of asked) {
			const v = value(f.id);
			if (f.type === 'checkbox') {
				w.need(18);
				const y = w.y + 1;
				pdf.rect(w.left, y, 10, 10, v === L('Agreed') ? BRAND : RULE);
				if (v === L('Agreed')) pdf.text('X', w.left + 2.2, y + 8.4, { size: 8, font: 'bold', color: [255, 255, 255] });
				w.flow([{ text: f.label }], { indent: 18 });
				w.gap(4);
				continue;
			}
			w.need(34);
			w.flow([{ text: f.label, color: MUTED }], { size: 8.5, leading: 12 });
			w.flow([{ text: v || L('(left blank)'), bold: !!v, color: v ? INK : MUTED }], { size: 10.5 });
			w.gap(5);
		}
	}

	// Signature
	w.need(110);
	w.gap(14);
	w.flow([{ text: L('Signature'), color: MUTED }], { size: 8.5, leading: 12 });
	w.flow([{ text: rec.signature.name, bold: true }], { size: 17, leading: 24 });
	pdf.line(w.left, w.y, w.left + 260, w.y, INK, 0.8);
	w.gap(6);
	w.flow([{ text: L('Signed electronically by {0} for {1}, {2}.', [rec.signature.name, rec.player.name, stamp(rec.signedAt)]) }], { size: 9 });
	if (rec.consent) {
		w.gap(4);
		w.flow([{ text: L('The signer agreed: “{0}”', [recLocale === 'zh' ? translate('en', 'I agree to sign electronically. My typed name is my signature, the same as signing on paper, and I agree to get my copy of this record electronically.') : rec.consent]), color: MUTED }], { size: 8.5 });
	}
	footer(pdf.pageCount);

	// Certificate page
	pdf.addPage();
	w.y = 60;
	w.flow([{ text: L('Signing certificate'), bold: true }], { size: 16, leading: 22 });
	w.flow([{ text: L('How this signature was made and how to check that the record hasn’t changed.'), color: MUTED }], { size: 9 });
	w.gap(4);
	w.rule(INK);
	const row = (label: string, v: string | null | undefined, mono = false) => {
		if (!v) return;
		w.need(30);
		w.flow([{ text: label, color: MUTED }], { size: 8, leading: 11 });
		w.flow([{ text: v }], { size: mono ? 8 : 9.5, leading: mono ? 11 : 13 });
		w.gap(5);
	};
	row(L('Document'), `${doc.title} · ${doc.from} · ${L('version {0}', [rec.form.version])}`);
	row(L('Signed for'), rec.player.name + (rec.player.birthdate ? ` (${L('born {0}', [dateFmt(rec.player.birthdate)])})` : ''));
	row(L('Signer'), `${rec.signature.name}${rec.signature.account ? ` · ${L('Somos Sports account {0}', [rec.signature.account])}` : ''}`);
	row(L('Method'), L('Typed name, signed in while logged in to their Somos Sports account'));
	row(L('Signed at'), stamp(rec.signedAt));
	row(L('Agreed to sign electronically'), rec.consent ? L('Yes, by checking the box before signing') : L('Not asked (signed in an older version of the app)'));
	row(L('IP address'), rec.ip);
	row(L('Device'), rec.userAgent);
	row(L('Language shown'), ({ en: 'English', es: 'Español', zh: 'Chinese' } as Record<string, string>)[recLocale] ?? recLocale);
	row(L('Record ID'), rec.record, true);
	if (seal.hash) {
		row(L('Record number in the chain'), String(seal.seq));
		row(L('SHA-256 of this record'), seal.hash, true);
		row(L('Previous record'), seal.prev, true);
		const ts = seal.check?.timestamp;
		row(L('Independent timestamp'), ts ? L('{0}, by {1} (RFC 3161)', [stamp(ts.time), ts.authority]) : L('Waiting for the timestamp authority. Download again later to include it.'));
		row(L('Record check'), seal.check?.intact && seal.check.linked ? L('Unchanged since signing, and still in the chain.') : L('This record doesn’t match its seal. Contact Somos Sports support.'));
		row(L('Check this copy'), L('Open {0} to confirm it against our records.', [verifyUrl]));
	} else {
		row(L('Seal'), L('Signed before sealed records were added. The date, time and signer above are from our records.'));
	}
	footer(pdf.pageCount);
	return pdf.toBuffer({ title: `${doc.title} - ${rec.player.name}` });
}

/** For the public verify page: no names, answers or contact details. */
export async function signatureCheck(responseId: string, code: string) {
	const r = await get<Row>(
		`SELECT r.*, f.title, COALESCE(t.name, l.name, '') from_name FROM form_responses r JOIN forms f ON f.id = r.form_id LEFT JOIN teams t ON t.id = f.team_id LEFT JOIN leagues l ON l.id = f.league_id WHERE r.id = ?`,
		responseId
	);
	if (!r?.record_hash || !code || verifyCode(r.record_hash) !== code.toLowerCase()) throw notFound('No signed form matches that link. Check the code on the copy.');
	const check = (await checkSeal(r))!;
	const rec = recordOf(r);
	return { title: rec.form.title, from: rec.form.from, signedAt: rec.signedAt, record: Number(r.seq), intact: check.intact && check.linked, timestamp: check.timestamp };
}
