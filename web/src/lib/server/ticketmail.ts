/**
 * Tickets for buyers: the passes, the PDF and the email that brings them.
 *
 *  - Each ticket shows its event, seat (or general admission), the holder and a
 *    QR code. The email links to the order page and each ticket's wallet passes,
 *    shows each QR code (a hosted PNG, since mail apps block inline images
 *    of other kinds), and attaches a PDF of every ticket.
 *  - Text is in the buyer's language. The PDF uses Helvetica, which has no
 *    Chinese, so Chinese orders get the PDF's labels in English (names print as
 *    they can); the email itself is fully translated.
 */
import QRCode from 'qrcode';
import { all, get, run, now } from './db.ts';
import { sendEmail, type Email } from './email.ts';
import { Pdf, textWidth } from './pdf.ts';

/** Split text into lines that fit the width. */
function wrap(text: string, size: number, width: number) {
	const lines: string[] = [];
	let line = '';
	for (const word of text.split(/\s+/)) {
		const next = line ? `${line} ${word}` : word;
		if (line && textWidth(next, size) > width) {
			lines.push(line);
			line = word;
		} else line = next;
	}
	return line ? [...lines, line] : lines;
}
import { t, withLocale } from './locale.ts';
import { isLocale, dateLocaleFor, type Locale } from '../i18n/core.ts';
import { orderKey, qrPayload } from './ticketcodes.ts';
import { appleWalletReady, googleWalletUrl, type PassTicket } from './wallets.ts';
import { money } from './payments.ts';

export const publicBase = (fallback?: string) => (process.env.PUBLIC_BASE_URL?.replace(/\/$/, '') || fallback || 'http://localhost:5173');

interface Row {
	id: string;
	kind: 'admission' | 'parking';
	qr_nonce: string;
	row_label: string | null;
	seat_label: string | null;
	section_name: string | null;
	tier_name: string;
	charged_cents: number;
	color: string;
}

export interface OrderTickets {
	orderId: string;
	code: string;
	key: string;
	locale: Locale;
	buyerName: string;
	buyerEmail: string;
	totalCents: number;
	title: string;
	orgName: string;
	venueName: string;
	venueAddress: string | null;
	startsAt: string;
	/** Where the event happens (its time zone), for every printed time. */
	timeZone: string;
	tickets: (PassTicket & { priceCents: number })[];
}

/** An order's issued tickets, with everything a pass, PDF or email needs, in the buyer's language. */
/**
 * The time zone an event happens in: its game's home team's, else the most common one among the
 * organization's league teams, else Pacific. (Venues don't carry one of their own yet.)
 */
export async function eventTimeZone(eventId: string) {
	const r = await get<{ tz: string | null }>(
		`SELECT COALESCE(
		   (SELECT t.timezone FROM ticket_events e JOIN matches m ON m.id = e.match_id JOIN teams t ON t.id = m.home_team_id WHERE e.id = ?),
		   (SELECT t.timezone FROM ticket_events e JOIN leagues l ON l.org_id = e.org_id JOIN divisions d ON d.league_id = l.id JOIN division_teams dt ON dt.division_id = d.id JOIN teams t ON t.id = dt.team_id
		    WHERE e.id = ? GROUP BY t.timezone ORDER BY COUNT(*) DESC LIMIT 1)
		 ) tz`,
		eventId,
		eventId
	);
	return r?.tz || 'America/Los_Angeles';
}

export async function orderTickets(orderId: string): Promise<OrderTickets | null> {
	const o = await get<{ id: string; status: string; buyer_name: string; buyer_email: string; charged_cents: number; locale: string | null; event_id: string; code: string; title: string; starts_at: string; doors_at: string | null; org_name: string; venue_name: string; venue_address: string | null }>(
		`SELECT o.id, o.status, o.buyer_name, o.buyer_email, o.charged_cents, o.locale, e.id event_id, e.code, e.title, e.starts_at, e.doors_at, g.name org_name, v.name venue_name, v.address venue_address
		 FROM ticket_orders o JOIN ticket_events e ON e.id = o.ticket_event_id JOIN organizations g ON g.id = e.org_id JOIN venues v ON v.id = e.venue_id WHERE o.id = ?`,
		orderId
	);
	if (!o || o.status !== 'paid') return null;
	const locale: Locale = isLocale(o.locale) ? o.locale : 'en';
	const rows = await all<Row>(
		`SELECT i.id, i.kind, i.qr_nonce, x.row_label, x.seat_label, s.name section_name, i.tier_name, i.charged_cents, COALESCE(tt.color, s.color, '#2f6fde') color
		 FROM ticket_items i LEFT JOIN venue_sections s ON s.id = i.section_id LEFT JOIN venue_seats x ON x.id = i.seat_id LEFT JOIN ticket_tiers tt ON tt.id = i.tier_id
		 WHERE i.order_id = ? AND i.status = 'sold' AND i.qr_nonce IS NOT NULL ORDER BY i.kind, s.name, x.sort, i.tier_name, i.created_at`,
		orderId
	);
	return withLocale(locale, async () => {
		const labels = {
			section: t('Section'),
			row: t('Row'),
			seat: t('Seat'),
			admission: t('General admission'),
			parking: t('Parking'),
			lot: t('Lot'),
			date: t('Date'),
			doors: t('Doors open'),
			venue: t('Venue'),
			holder: t('Ticket holder'),
			order: t('Order'),
			terms: t('Good to know'),
			termsText: t('Each ticket gets one person in, once. Keep your QR code private: whoever shows it first gets in.')
		};
		const tickets = await Promise.all(
			rows.map(async (r) => ({
				itemId: r.id,
				kind: r.kind,
				qr: await qrPayload(r.id, r.qr_nonce),
				eventId: o.event_id,
				title: o.title,
				orgName: o.org_name,
				venueName: o.venue_name,
				venueAddress: o.venue_address,
				startsAt: o.starts_at,
				doorsAt: o.doors_at,
				section: r.section_name ?? r.tier_name,
				row: r.row_label,
				seat: r.seat_label,
				tierName: r.tier_name,
				holder: o.buyer_name,
				orderId: o.id,
				color: r.color,
				priceCents: Number(r.charged_cents),
				labels
			}))
		);
		return {
			orderId: o.id,
			code: o.code,
			key: await orderKey(o.id),
			locale,
			buyerName: o.buyer_name,
			buyerEmail: o.buyer_email,
			totalCents: Number(o.charged_cents),
			title: o.title,
			orgName: o.org_name,
			venueName: o.venue_name,
			venueAddress: o.venue_address,
			startsAt: o.starts_at,
			timeZone: await eventTimeZone(o.event_id),
			tickets
		};
	});
}

/** Links for a buyer (all carry the order key, so they work from an email without signing in). */
export function ticketLinks(o: Pick<OrderTickets, 'orderId' | 'code' | 'key'>, base = '') {
	const k = encodeURIComponent(o.key);
	return {
		order: `${base}/t/${o.code}/order/${o.orderId}?token=${k}`,
		pdf: `${base}/api/v1/public/ticket-orders/${o.orderId}/tickets.pdf?key=${k}`,
		qr: (itemId: string) => `${base}/api/v1/public/ticket-items/${itemId}/qr.png?key=${k}`,
		apple: (itemId: string) => (appleWalletReady() ? `${base}/api/v1/public/ticket-items/${itemId}/pass.pkpass?key=${k}` : null)
	};
}

/** A QR code as PNG. */
export const qrPng = (payload: string) => QRCode.toBuffer(payload, { errorCorrectionLevel: 'M', margin: 2, width: 480, color: { dark: '#111111', light: '#ffffff' } });

const hexRgb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** Every ticket in the order, one to a page (so each can be printed, handed out or shown on its own), with vector QR codes. */
export async function ticketsPdf(o: OrderTickets) {
	// Helvetica has no Chinese: use English labels for Chinese orders.
	const locale = o.locale === 'zh' ? 'en' : o.locale;
	return withLocale(locale, () => {
		const pdf = new Pdf();
		const when = (iso: string) => new Date(iso).toLocaleString(dateLocaleFor(locale), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: o.timeZone, timeZoneName: 'short' });
		const grey: [number, number, number] = [107, 114, 128];
		const L = 54;
		const W = 504;
		o.tickets.forEach((tk, i) => {
			if (i > 0) pdf.addPage();
			const color = hexRgb(tk.color);
			// The card.
			pdf.rect(L, 48, W, 690, [248, 249, 251]);
			pdf.rect(L, 48, W, 96, color);
			pdf.text(o.orgName.toUpperCase(), L + 24, 82, { size: 11, font: 'bold', color: [255, 255, 255], maxWidth: W - 140 });
			pdf.text(o.title, L + 24, 116, { size: 24, font: 'bold', color: [255, 255, 255], maxWidth: W - 48 });
			if (o.tickets.length > 1) pdf.text(t('Ticket {0} of {1}', [i + 1, o.tickets.length]), L + W - 24, 82, { size: 10, font: 'bold', color: [255, 255, 255], align: 'right' });
			pdf.text(when(o.startsAt), L + 24, 178, { size: 14, font: 'bold' });
			pdf.text([o.venueName, o.venueAddress].filter(Boolean).join(' · '), L + 24, 198, { size: 11, color: [75, 85, 99], maxWidth: W - 48 });

			// The QR code, big and centred, drawn as squares.
			const qr = QRCode.create(tk.qr, { errorCorrectionLevel: 'M' });
			const n = qr.modules.size;
			const box = 260;
			const cell = box / (n + 4);
			const qx = L + (W - box) / 2;
			const qy = 222;
			pdf.rect(qx, qy, box, box, [255, 255, 255]);
			for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.get(x, y)) pdf.rect(qx + (x + 2) * cell, qy + (y + 2) * cell, cell + 0.05, cell + 0.05, [17, 17, 17]);
			pdf.text(tk.itemId.slice(-8).toUpperCase(), qx + box / 2, qy + box + 20, { size: 12, font: 'bold', align: 'center', color: grey });

			// Where to sit.
			const row = 548;
			if (tk.kind === 'parking') {
				pdf.text(t('Parking pass').toUpperCase(), L + W / 2, row, { size: 9, font: 'bold', color: grey, align: 'center' });
				pdf.text(tk.section, L + W / 2, row + 32, { size: 30, font: 'bold', align: 'center', maxWidth: W - 48 });
			} else if (tk.row && tk.seat) {
				const cells: [string, string][] = [[t('Section'), tk.section], [t('Row'), tk.row], [t('Seat'), tk.seat]];
				const cw = (W - 48) / 3;
				cells.forEach(([label, value], j) => {
					const cx = L + 24 + j * cw + cw / 2;
					pdf.text(label.toUpperCase(), cx, row, { size: 9, font: 'bold', color: grey, align: 'center' });
					pdf.text(value, cx, row + 32, { size: 30, font: 'bold', align: 'center', maxWidth: cw - 8 });
				});
			} else {
				pdf.text(t('General admission').toUpperCase(), L + W / 2, row, { size: 9, font: 'bold', color: grey, align: 'center' });
				pdf.text(tk.section, L + W / 2, row + 32, { size: 30, font: 'bold', align: 'center', maxWidth: W - 48 });
			}
			pdf.line(L + 24, 604, L + W - 24, 604, [229, 231, 235], 1);

			// Who it's for.
			pdf.text(t('Ticket holder').toUpperCase(), L + 24, 630, { size: 9, font: 'bold', color: grey });
			pdf.text(tk.holder, L + 24, 648, { size: 13, maxWidth: W / 2 - 24 });
			pdf.text(t('Ticket type').toUpperCase(), L + W - 24, 630, { size: 9, font: 'bold', color: grey, align: 'right' });
			pdf.text(`${tk.tierName} · ${tk.priceCents ? money(tk.priceCents) : t('Free')}`, L + W - 24, 648, { size: 13, align: 'right', maxWidth: W / 2 - 24 });
			wrap(tk.kind === 'parking' ? t('Each pass parks one vehicle, once. Show it at the parking entrance.') : t('Each ticket gets one person in, once. Keep your QR code private: whoever shows it first gets in.'), 9, W - 48).forEach((line, j) =>
				pdf.text(line, L + 24, 690 + j * 12, { size: 9, color: grey })
			);
		});
		return pdf.toBuffer({ title: o.title });
	});
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The tickets email, in the buyer's language. */
export async function ticketsEmail(o: OrderTickets, base: string): Promise<Email> {
	const links = ticketLinks(o, base);
	const pdf = await ticketsPdf(o);
	return withLocale(o.locale, () => {
		const when = new Date(o.startsAt).toLocaleString(dateLocaleFor(o.locale), { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: o.timeZone, timeZoneName: 'short' });
		const google = googleWalletUrl(o.tickets, base);
		const seatLine = (tk: OrderTickets['tickets'][number]) =>
			tk.kind === 'parking' ? t('Parking · {0}', [tk.section]) : tk.row && tk.seat ? t('{0} · Row {1}, seat {2}', [tk.section, tk.row, tk.seat]) : t('{0} · General admission', [tk.section]);
		const subject = t('Your tickets: {0}', [o.title]);
		const text = [
			t('Hi {0},', [o.buyerName]),
			t('Here are your tickets for {0} at {1}, {2}.', [o.title, o.venueName, when]),
			...o.tickets.map((tk) => `• ${seatLine(tk)} (${tk.tierName})`),
			t('Show the QR code on each ticket at the gate. They’re in the attached PDF, and on your order page: {0}', [links.order]),
			...(google ? [`${t('Add to Google Wallet')}: ${google}`] : []),
			t('Total paid: {0}', [money(o.totalCents)])
		].join('\n\n');
		const cards = o.tickets
			.map((tk) => {
				const apple = links.apple(tk.itemId);
				return `<div style="border-radius:14px;overflow:hidden;border:1px solid #e5e7eb;margin:0 0 18px;background:#fff">
<div style="background:${tk.color};color:#fff;padding:14px 18px"><div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;opacity:.85">${esc(o.orgName)}</div><div style="font-size:20px;font-weight:800;margin-top:2px">${esc(o.title)}</div></div>
<div style="padding:16px 18px">
<table role="presentation" width="100%" style="border-collapse:collapse"><tr>
<td style="vertical-align:top">
<div style="font-size:13px;color:#4b5563">${esc(when)}</div>
<div style="font-size:13px;color:#4b5563;margin-bottom:12px">${esc(o.venueName)}</div>
<div style="font-size:18px;font-weight:800">${esc(seatLine(tk))}</div>
<div style="font-size:13px;color:#4b5563">${esc(tk.tierName)} · ${esc(tk.holder)}</div>
</td>
<td style="vertical-align:top;text-align:right;width:150px"><img src="${esc(links.qr(tk.itemId))}" width="140" height="140" alt="${esc(t('QR code'))}" style="display:block;margin-left:auto"><div style="font-size:11px;color:#6b7280;margin-top:4px">${esc(tk.itemId.slice(-8).toUpperCase())}</div></td>
</tr></table>
${apple ? `<a href="${esc(apple)}" style="display:inline-block;margin-top:12px;background:#000;color:#fff;text-decoration:none;padding:8px 14px;border-radius:8px;font-size:13px;font-weight:600">${esc(t('Add to Apple Wallet'))}</a>` : ''}
</div></div>`;
			})
			.join('');
		const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#f5f5f4;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#1c1917">
<div style="max-width:560px;margin:0 auto;padding:28px 16px">
<div style="font-weight:700;font-size:18px;margin-bottom:18px">Somos Sports</div>
<p style="margin:0 0 6px;font-size:16px">${esc(t('Hi {0},', [o.buyerName]))}</p>
<p style="margin:0 0 18px;line-height:1.5">${esc(t('Here are your tickets. Show the QR code on each one at the gate.'))}</p>
${cards}
<p style="margin:18px 0 8px"><a href="${esc(links.order)}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600">${esc(t('View your tickets'))}</a>
${google ? ` <a href="${esc(google)}" style="display:inline-block;background:#1f1f1f;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600;margin-left:6px">${esc(t('Add to Google Wallet'))}</a>` : ''}</p>
<p style="font-size:13px;color:#57534e;line-height:1.5">${esc(t('Total paid: {0}', [money(o.totalCents)]))} · ${esc(t('Your tickets are also attached as a PDF.'))}</p>
<p style="font-size:12px;color:#78716c;line-height:1.5;margin-top:20px">${esc(t('Each ticket gets one person in, once. Keep your QR code private: whoever shows it first gets in.'))}</p>
</div></body></html>`;
		return { to: o.buyerEmail, subject, text, html, attachments: [{ filename: 'tickets.pdf', content: pdf }] };
	});
}

/** Email the buyer their tickets (on payment, or when they ask again). */
export async function sendTicketsEmail(orderId: string, base?: string) {
	const o = await orderTickets(orderId);
	if (!o || !o.tickets.length) return false;
	await sendEmail(await ticketsEmail(o, publicBase(base)));
	await run('UPDATE ticket_orders SET emailed_at = ? WHERE id = ?', now(), orderId);
	return true;
}
