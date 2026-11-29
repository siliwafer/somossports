/**
 * Card disputes (chargebacks), from Stripe's charge.dispute.* webhooks. Each is tied to what was
 * paid (a payment line or a ticket order) and who was paid, through the payout record of the charge.
 * A new dispute puts that payee on watch and tells staff; the evidence itself is sent from Stripe.
 */
import { all, get, run, now } from './db.ts';
import type { SessionUser } from './auth.ts';
import { notFound } from './errors.ts';
import { notify } from './notify.ts';
import { opsUserIds, requireStaff } from './staff.ts';
import { staffAudit } from './audit.ts';

interface StripeDispute {
	id: string;
	charge: string | null;
	amount: number;
	reason?: string | null;
	status: string;
	evidence_details?: { due_by?: number | null } | null;
}

export async function applyDispute(d: StripeDispute) {
	const ts = now();
	const dueBy = d.evidence_details?.due_by ? new Date(d.evidence_details.due_by * 1000).toISOString() : null;
	const known = await get<{ id: string }>('SELECT id FROM disputes WHERE id = ?', d.id);
	if (known) {
		await run('UPDATE disputes SET status = ?, evidence_due_by = COALESCE(?, evidence_due_by), amount_cents = ?, updated_at = ? WHERE id = ?', d.status, dueBy, d.amount, ts, d.id);
		return;
	}
	const t = d.charge
		? await get<{ source_kind: string; source_id: string; payee_kind: string; payee_id: string; title: string }>(
				'SELECT source_kind, source_id, payee_kind, payee_id, title FROM payout_transfers WHERE stripe_charge_id = ?',
				d.charge
			)
		: undefined;
	await run(
		`INSERT INTO disputes (id, stripe_charge_id, amount_cents, reason, status, evidence_due_by, source_kind, source_id, payee_kind, payee_id, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
		d.id, d.charge, d.amount, d.reason ?? null, d.status, dueBy, t?.source_kind ?? null, t?.source_id ?? null, t?.payee_kind ?? null, t?.payee_id ?? null, ts, ts
	);
	if (t?.payee_kind === 'org') await run("UPDATE organizations SET trust = 'watch', trust_note = COALESCE(trust_note, 'Card dispute') WHERE id = ? AND trust = 'normal'", t.payee_id);
	if (t?.payee_kind === 'team') await run("UPDATE teams SET trust = 'watch', trust_note = COALESCE(trust_note, 'Card dispute') WHERE id = ? AND trust = 'normal'", t.payee_id);
	await notify(await opsUserIds(), { kind: 'safety', title: 'Card dispute', body: `${(d.amount / 100).toFixed(2)} disputed${t ? ` (${t.title})` : ''}: ${d.reason ?? 'no reason given'}`, path: '/ops/disputes' });
}

export interface DisputeRow {
	id: string;
	chargeId: string | null;
	amountCents: number;
	reason: string | null;
	status: string;
	evidenceDueBy: string | null;
	sourceKind: string | null;
	sourceId: string | null;
	payeeKind: string | null;
	payeeId: string | null;
	payeeName: string | null;
	payerUserId: string | null;
	payerName: string | null;
	note: string | null;
	createdAt: string;
	updatedAt: string;
}

const OPEN = ['warning_needs_response', 'needs_response', 'warning_under_review', 'under_review'];

export async function listDisputes(user: SessionUser, which: 'open' | 'all' = 'open'): Promise<DisputeRow[]> {
	requireStaff(user, 'money');
	const rows = await all<Record<string, any>>(
		`SELECT d.*, COALESCE(o.name, t.name) payee_name,
		   COALESCE(tko.buyer_user_id, pu.id) payer_user_id, COALESCE(tko.buyer_name, pu.name, h.name) payer_name
		 FROM disputes d
		 LEFT JOIN organizations o ON d.payee_kind = 'org' AND o.id = d.payee_id
		 LEFT JOIN teams t ON d.payee_kind = 'team' AND t.id = d.payee_id
		 LEFT JOIN ticket_orders tko ON d.source_kind = 'ticket_order' AND tko.id = d.source_id
		 LEFT JOIN payments p ON d.source_kind = 'payment' AND p.id = d.source_id
		 LEFT JOIN users pu ON pu.id = p.paid_by
		 LEFT JOIN households h ON h.id = p.household_id
		 ${which === 'open' ? `WHERE d.status IN (${OPEN.map(() => '?').join(', ')})` : ''}
		 ORDER BY COALESCE(d.evidence_due_by, d.created_at) LIMIT 300`,
		...(which === 'open' ? OPEN : [])
	);
	return rows.map((r) => ({
		id: r.id,
		chargeId: r.stripe_charge_id,
		amountCents: Number(r.amount_cents),
		reason: r.reason,
		status: r.status,
		evidenceDueBy: r.evidence_due_by,
		sourceKind: r.source_kind,
		sourceId: r.source_id,
		payeeKind: r.payee_kind,
		payeeId: r.payee_id,
		payeeName: r.payee_name,
		payerUserId: r.payer_user_id,
		payerName: r.payer_name,
		note: r.note,
		createdAt: r.created_at,
		updatedAt: r.updated_at
	}));
}

/** Staff notes on a dispute (what was sent as evidence, who was contacted). */
export async function noteDispute(user: SessionUser, disputeId: string, note: unknown) {
	requireStaff(user, 'money');
	const d = await get<{ id: string; payer: string | null }>('SELECT id, NULL payer FROM disputes WHERE id = ?', disputeId);
	if (!d) throw notFound('Dispute not found');
	const text = typeof note === 'string' ? note.trim().slice(0, 2000) : '';
	await run('UPDATE disputes SET note = ?, updated_at = ? WHERE id = ?', text || null, now(), disputeId);
	await staffAudit(user, 'ops.dispute', { kind: 'dispute', id: disputeId }, { note: text ? `[${text.length} characters]` : null });
}
