/**
 * Reading simple uploads with Claude: a roster typed into a doc, a photo of a paper
 * roster, a PDF schedule, a scanned medical form to rebuild. Everything else waits for
 * Somos Sports staff.
 *
 * Spending stays capped:
 *  - ANTHROPIC_API_KEY unset (or IMPORT_AI=off): never calls Claude.
 *  - Only small files: text up to 30,000 characters, PDFs up to 3 MB, images up to 4 MB.
 *  - Before each call the exact input is counted (free) and the worst-case cost checked
 *    against what's left this month (IMPORT_AI_MONTHLY_USD, default $5) and for this
 *    import (IMPORT_AI_PER_IMPORT_USD, default $0.50). Actual spend is recorded in ai_usage.
 *  - Model: IMPORT_AI_MODEL, default claude-opus-5-5, at low effort.
 */
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { all, get, run, now, id } from './db.ts';
import type { ImportKind, ImportProposal } from '../types.ts';

export const AI_TEXT_MAX = 30_000;
const PDF_MAX = 3 * 1024 * 1024;
const IMAGE_MAX = 4 * 1024 * 1024;
const MAX_OUTPUT = 8000;

/** $ per million tokens: [input, output]. Unknown models are priced as Opus 5.5. */
const PRICES: Record<string, [number, number]> = {
	'claude-opus-5-5': [4, 20],
	'claude-sonnet-5-5': [2, 10],
	'claude-haiku-5-5': [0.1, 0.5],
	'claude-opus-5': [5, 25],
	'claude-opus-4-8': [5, 25],
	'claude-sonnet-5': [2, 10]
};
const price = (model: string) => PRICES[model] ?? PRICES['claude-opus-5-5'];

export const aiModel = () => process.env.IMPORT_AI_MODEL || 'claude-opus-5-5';
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY && process.env.IMPORT_AI !== 'off';
const monthlyCap = () => Number(process.env.IMPORT_AI_MONTHLY_USD ?? 5);
const perImportCap = () => Number(process.env.IMPORT_AI_PER_IMPORT_USD ?? 0.5);

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic());

/** Spend so far this calendar month and on one import. */
export async function aiSpend(importId?: string) {
	const month = new Date().toISOString().slice(0, 7);
	const m = await get<{ usd: number | null }>("SELECT SUM(cost_usd) usd FROM ai_usage WHERE created_at >= ?", `${month}-01`);
	const i = importId ? await get<{ usd: number | null }>('SELECT SUM(cost_usd) usd FROM ai_usage WHERE import_id = ?', importId) : null;
	return { month: Number(m?.usd ?? 0), import: Number(i?.usd ?? 0), monthlyCap: monthlyCap(), perImportCap: perImportCap() };
}

export async function recentUsage(limit = 50) {
	return all<{ id: string; import_id: string | null; file_id: string | null; model: string; input_tokens: number; output_tokens: number; cost_usd: number; created_at: string }>(
		'SELECT * FROM ai_usage ORDER BY created_at DESC LIMIT ?',
		limit
	);
}

type Block = Anthropic.Beta.Messages.BetaContentBlockParam;

/** The file as something Claude can read, or why it's not a simple job. */
export function aiInput(bytes: Buffer, name: string, type: string, text: string | null): { blocks: Block[] } | { reason: string } {
	if (text !== null) {
		if (text.length > AI_TEXT_MAX) return { reason: 'too long to read automatically' };
		return { blocks: [{ type: 'text', text: `File: ${name}\n\n${text}` }] };
	}
	if (type === 'application/pdf' || name.toLowerCase().endsWith('.pdf')) {
		if (bytes.length > PDF_MAX) return { reason: 'PDF too large to read automatically' };
		return { blocks: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: bytes.toString('base64') } }, { type: 'text', text: `File: ${name}` }] };
	}
	const image = ({ 'image/jpeg': 'image/jpeg', 'image/png': 'image/png', 'image/gif': 'image/gif', 'image/webp': 'image/webp' } as const)[type as 'image/png'];
	if (image) {
		if (bytes.length > IMAGE_MAX) return { reason: 'photo too large to read automatically' };
		return { blocks: [{ type: 'image', source: { type: 'base64', media_type: image, data: bytes.toString('base64') } }, { type: 'text', text: `File: ${name}` }] };
	}
	return { reason: 'not a kind of file we read automatically' };
}

const SYSTEM = `You help youth and adult sports teams move their records into Somos Sports. You get one file a coach, club or league uploaded: a spreadsheet, a document, a PDF or a photo.

Decide what it is:
- "roster": a list of players (names, maybe birthdates, jersey numbers, positions, parent or guardian contacts).
- "schedule": games, practices or tournaments with dates.
- "form": a blank form families fill in (waiver, medical form, consent, registration questions) that should be rebuilt as an online form.
- "contacts": a contact list that isn't a player roster.
- "payments": dues, fees or payment records.
- "other": anything else.

Extract only for roster, schedule and form; leave the other fields null. Copy what the file says and never invent people, dates or answers. Dates are YYYY-MM-DD (assume US month/day order for slashes; if a schedule gives no year, use the next upcoming date). Times are 24-hour HH:MM in the local time the file states. For a form, list the questions families answer as fields (not the instructions), and put waiver or policy text in body. In warnings, briefly note anything unclear (missing birthdates, unreadable handwriting, ambiguous dates). If a file holds both a roster and a schedule, pick whichever has more rows and mention the other in warnings.`;

const nullable = (schema: object) => ({ anyOf: [schema, { type: 'null' }] });
const str = { type: 'string' };
const SCHEMA = {
	type: 'object',
	additionalProperties: false,
	required: ['kind', 'summary', 'warnings', 'roster', 'schedule', 'form'],
	properties: {
		kind: { type: 'string', enum: ['roster', 'schedule', 'form', 'contacts', 'payments', 'other'] },
		summary: { type: 'string', description: 'One short sentence on what the file is.' },
		warnings: { type: 'array', items: str },
		roster: nullable({
			type: 'array',
			items: {
				type: 'object',
				additionalProperties: false,
				required: ['firstName', 'lastName', 'birthdate', 'jersey', 'position', 'guardianName', 'guardianEmail', 'guardianPhone'],
				properties: {
					firstName: str,
					lastName: str,
					birthdate: nullable(str),
					jersey: nullable(str),
					position: nullable(str),
					guardianName: nullable(str),
					guardianEmail: nullable(str),
					guardianPhone: nullable(str)
				}
			}
		}),
		schedule: nullable({
			type: 'array',
			items: {
				type: 'object',
				additionalProperties: false,
				required: ['type', 'title', 'opponent', 'homeAway', 'date', 'start', 'end', 'locationName', 'address', 'notes'],
				properties: {
					type: { type: 'string', enum: ['game', 'practice', 'tournament', 'event'] },
					title: nullable(str),
					opponent: nullable(str),
					homeAway: nullable({ type: 'string', enum: ['home', 'away', 'neutral'] }),
					date: str,
					start: str,
					end: nullable(str),
					locationName: nullable(str),
					address: nullable(str),
					notes: nullable(str)
				}
			}
		}),
		form: nullable({
			type: 'object',
			additionalProperties: false,
			required: ['title', 'body', 'fields'],
			properties: {
				title: str,
				body: nullable(str),
				fields: {
					type: 'array',
					items: {
						type: 'object',
						additionalProperties: false,
						required: ['label', 'type', 'required'],
						properties: { label: str, type: { type: 'string', enum: ['text', 'longtext', 'yesno', 'date'] }, required: { type: 'boolean' } }
					}
				}
			}
		})
	}
} as const;

const Ns = z.string().nullable();
const Reply = z.object({
	kind: z.enum(['roster', 'schedule', 'form', 'contacts', 'payments', 'other']),
	summary: z.string(),
	warnings: z.array(z.string()),
	roster: z
		.array(z.object({ firstName: z.string(), lastName: z.string(), birthdate: Ns, jersey: Ns, position: Ns, guardianName: Ns, guardianEmail: Ns, guardianPhone: Ns }))
		.nullable(),
	schedule: z
		.array(
			z.object({
				type: z.enum(['game', 'practice', 'tournament', 'event']),
				title: Ns,
				opponent: Ns,
				homeAway: z.enum(['home', 'away', 'neutral']).nullable(),
				date: z.string(),
				start: z.string(),
				end: Ns,
				locationName: Ns,
				address: Ns,
				notes: Ns
			})
		)
		.nullable(),
	form: z
		.object({ title: z.string(), body: Ns, fields: z.array(z.object({ label: z.string(), type: z.enum(['text', 'longtext', 'yesno', 'date']), required: z.boolean() })) })
		.nullable()
});

export type AiResult =
	| { ok: true; kind: ImportKind; summary: string; proposal: ImportProposal | null; costUsd: number }
	| { ok: false; reason: string; costUsd: number };

/**
 * Classify a file and read out a roster, schedule or form. Never goes over the caps:
 * returns { ok: false } with a reason instead, and the file waits for staff.
 */
export async function readWithAi(blocks: Block[], ctx: { importId: string; fileId: string }): Promise<AiResult> {
	if (!aiEnabled()) return { ok: false, reason: 'automatic reading is off', costUsd: 0 };
	const model = aiModel();
	const [inPrice, outPrice] = price(model);
	const request = {
		model,
		system: SYSTEM,
		messages: [{ role: 'user' as const, content: [...blocks, { type: 'text' as const, text: 'What is this file? Extract it if it is a roster, schedule or form.' }] }]
	};
	try {
		// Counting is free: it tells us the exact input before we spend anything.
		const counted = await anthropic().beta.messages.countTokens({ ...request, output_config: { format: { type: 'json_schema', schema: SCHEMA } } });
		const worst = (counted.input_tokens * inPrice + MAX_OUTPUT * outPrice) / 1e6;
		const spend = await aiSpend(ctx.importId);
		if (spend.month + worst > spend.monthlyCap) return { ok: false, reason: 'monthly reading budget reached', costUsd: 0 };
		if (spend.import + worst > spend.perImportCap) return { ok: false, reason: 'this import reached its reading budget', costUsd: 0 };

		const response = await anthropic().beta.messages.create({
			...request,
			max_tokens: MAX_OUTPUT,
			betas: ['server-side-fallback-2026-07-01'],
			fallbacks: 'default',
			output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } }
		});
		const u = response.usage;
		const [pi, po] = price(response.model);
		const input = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
		const costUsd = (input * pi + u.output_tokens * po) / 1e6;
		await run(
			'INSERT INTO ai_usage (id, import_id, file_id, model, input_tokens, output_tokens, cost_usd, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
			id('aiu'),
			ctx.importId,
			ctx.fileId,
			response.model,
			input,
			u.output_tokens,
			costUsd,
			now()
		);
		if (response.stop_reason === 'refusal') return { ok: false, reason: 'Claude declined to read this file', costUsd };
		if (response.stop_reason === 'max_tokens') return { ok: false, reason: 'too much to read automatically', costUsd };
		const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
		const parsed = Reply.safeParse(JSON.parse(text));
		if (!parsed.success) return { ok: false, reason: 'could not read the result', costUsd };
		const r = parsed.data;
		const warnings = r.warnings.length ? r.warnings : undefined;
		const proposal: ImportProposal | null =
			r.kind === 'roster' && r.roster?.length
				? { kind: 'roster', rows: r.roster, warnings }
				: r.kind === 'schedule' && r.schedule?.length
					? { kind: 'schedule', events: r.schedule, warnings }
					: r.kind === 'form' && r.form
						? { kind: 'form', form: r.form, warnings }
						: null;
		return { ok: true, kind: r.kind, summary: r.summary, proposal, costUsd };
	} catch (err) {
		if (err instanceof Anthropic.RateLimitError) return { ok: false, reason: 'busy, try again later', costUsd: 0 };
		if (err instanceof Anthropic.APIError) {
			console.error('[imports] Claude API error', err.status, err.message);
			return { ok: false, reason: 'automatic reading failed', costUsd: 0 };
		}
		if (err instanceof SyntaxError) return { ok: false, reason: 'could not read the result', costUsd: 0 };
		throw err;
	}
}
