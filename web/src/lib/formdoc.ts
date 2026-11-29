/**
 * A form's document: plain text with fields placed right in the sentences,
 * so a signed copy reads "I, Ana Rivera, parent of Mia Rivera…" instead of
 * "I, ____________, parent of ____________".
 *
 * Stored body: paragraphs separated by a blank line, "# " for a heading,
 * "- " for a bullet, and {{id}} where a field's answer goes. The id is one of
 * the form's fields or an automatic one (the player's name, the signer, the
 * date…), filled in for each family. Fields that don't appear in the text are
 * asked as questions after it.
 *
 * In the editor the same text reads [[Field label]]; toEditor / fromEditor
 * convert between the two. The iOS and Android apps parse the stored form the
 * same way (FormDoc.swift, FormDoc.kt).
 */
import type { FormField } from './types.ts';

export const AUTO_FIELDS = [
	{ id: 'player', label: 'Player name' },
	{ id: 'birthdate', label: 'Player birthdate' },
	{ id: 'team', label: 'Team' },
	{ id: 'signer', label: 'Signer name' },
	{ id: 'date', label: 'Date signed' }
] as const;
export type AutoId = (typeof AUTO_FIELDS)[number]['id'];
export const isAuto = (id: string): id is AutoId => AUTO_FIELDS.some((a) => a.id === id);

export type Part = { text: string } | { field: string };
export interface Block {
	kind: 'h' | 'p' | 'li';
	parts: Part[];
}

const TOKEN = /\{\{([\w-]{1,40})\}\}/g;

function parts(line: string, known: (id: string) => boolean): Part[] {
	const out: Part[] = [];
	let last = 0;
	for (const m of line.matchAll(TOKEN)) {
		if (!known(m[1])) continue;
		if (m.index! > last) out.push({ text: line.slice(last, m.index) });
		out.push({ field: m[1] });
		last = m.index! + m[0].length;
	}
	if (last < line.length) out.push({ text: line.slice(last) });
	return out;
}

/** The body as headings, paragraphs and bullets. Unknown {{tokens}} stay as text. */
export function parseDoc(body: string | null | undefined, fields: Pick<FormField, 'id'>[]): Block[] {
	if (!body) return [];
	const ids = new Set(fields.map((f) => f.id));
	const known = (id: string) => ids.has(id) || isAuto(id);
	const blocks: Block[] = [];
	let para: string[] = [];
	const flush = () => {
		if (para.length) blocks.push({ kind: 'p', parts: parts(para.join(' '), known) });
		para = [];
	};
	for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
		const line = raw.trim();
		if (!line) flush();
		else if (line.startsWith('# ')) {
			flush();
			blocks.push({ kind: 'h', parts: parts(line.slice(2).trim(), known) });
		} else if (/^[-•*] /.test(line)) {
			flush();
			blocks.push({ kind: 'li', parts: parts(line.slice(2).trim(), known) });
		} else para.push(line);
	}
	flush();
	return blocks;
}

/** Field ids placed in the text, in order. */
export function placedIds(body: string | null | undefined, fields: Pick<FormField, 'id'>[]) {
	const seen: string[] = [];
	for (const b of parseDoc(body, fields)) for (const p of b.parts) if ('field' in p && !seen.includes(p.field)) seen.push(p.field);
	return seen;
}

/** Fields asked after the text: the ones it doesn't place. */
export const questions = <F extends Pick<FormField, 'id'>>(body: string | null | undefined, fields: F[]) => {
	const placed = new Set(placedIds(body, fields));
	return fields.filter((f) => !placed.has(f.id));
};

/** How an answer reads in the text. */
export function answerText(field: Pick<FormField, 'type'> | undefined, value: string | undefined, tr: (s: string) => string = (s) => s) {
	if (!value) return '';
	if (field?.type === 'yesno') return value === 'yes' ? tr('Yes') : value === 'no' ? tr('No') : value;
	if (field?.type === 'checkbox') return value === 'yes' ? tr('Agreed') : tr('Not agreed');
	return value;
}

/**
 * Stored body → editor text. `label` gives an automatic field's label in the editor's
 * language (so a Spanish-speaking coach sees [[Nombre del jugador]]).
 */
export function toEditor(body: string | null | undefined, fields: Pick<FormField, 'id' | 'label'>[], label: (s: string) => string = (s) => s) {
	if (!body) return '';
	return body.replace(TOKEN, (whole, id: string) => {
		const auto = AUTO_FIELDS.find((a) => a.id === id);
		if (auto) return `[[${label(auto.label)}]]`;
		const f = fields.find((x) => x.id === id);
		return f ? `[[${f.label}]]` : whole;
	});
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Editor text → stored body, matching [[labels]] to fields (or automatic ones). A
 * [[label]] that matches nothing adds a text field with that label.
 */
export function fromEditor<F extends FormField>(text: string, fields: F[], label: (s: string) => string = (s) => s): { body: string; fields: (F | FormField)[] } {
	const out: (F | FormField)[] = [...fields];
	const nextId = () => {
		let n = out.length + 1;
		while (out.some((f) => f.id === `q${n}`)) n++;
		return `q${n}`;
	};
	const body = text.replace(/\[\[([^\[\]\n]{1,120})\]\]/g, (_, raw: string) => {
		const want = norm(raw);
		const auto = AUTO_FIELDS.find((a) => norm(a.label) === want || norm(label(a.label)) === want);
		if (auto) return `{{${auto.id}}}`;
		let f = out.find((x) => norm(x.label) === want);
		if (!f) {
			f = { id: nextId(), label: raw.trim(), type: 'text', required: true };
			out.push(f);
		}
		return `{{${f.id}}}`;
	});
	return { body, fields: out };
}
