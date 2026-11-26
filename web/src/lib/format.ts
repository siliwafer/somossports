import { sport } from './sports.ts';
import { tr, dateLocale as loc } from './i18n/index.svelte.ts';

const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });

/** Local YYYY-MM-DD for grouping. */
export const dayKey = (iso: string) => dayKeyFmt.format(new Date(iso));

export function dayLabel(iso: string) {
	const d = new Date(iso);
	const today = dayKey(new Date().toISOString());
	const tomorrow = dayKey(new Date(Date.now() + 86400_000).toISOString());
	const k = dayKey(iso);
	const rest = d.toLocaleDateString(loc(), { weekday: 'long', month: 'short', day: 'numeric' });
	if (k === today) return `${tr('Today')} · ${rest}`;
	if (k === tomorrow) return `${tr('Tomorrow')} · ${rest}`;
	return rest;
}

export const time = (iso: string) => new Date(iso).toLocaleTimeString(loc(), { hour: 'numeric', minute: '2-digit' });
export const shortDate = (iso: string) => new Date(iso).toLocaleDateString(loc(), { weekday: 'short', month: 'short', day: 'numeric' });
export const dateTime = (iso: string) => `${shortDate(iso)}, ${time(iso)}`;

export function ago(iso: string) {
	const s = (Date.now() - Date.parse(iso)) / 1000;
	if (s < 60) return tr('just now');
	if (s < 3600) return tr('{0}m ago', [Math.floor(s / 60)]);
	if (s < 86400) return tr('{0}h ago', [Math.floor(s / 3600)]);
	if (s < 7 * 86400) return tr('{0}d ago', [Math.floor(s / 86400)]);
	return shortDate(iso);
}

/** Compact age for lists: "now", "5m", "3h", "2d", then the date. */
export function since(iso: string) {
	const s = (Date.now() - Date.parse(iso)) / 1000;
	if (s < 60) return tr('now');
	if (s < 3600) return tr('{0}m', [Math.floor(s / 60)]);
	if (s < 86400) return tr('{0}h', [Math.floor(s / 3600)]);
	if (s < 7 * 86400) return tr('{0}d', [Math.floor(s / 86400)]);
	return new Date(iso).toLocaleDateString(loc(), { month: 'short', day: 'numeric' });
}

/** Value for <input type="datetime-local"> in the viewer's timezone. */
export function toLocalInput(iso: string | null) {
	if (!iso) return '';
	const d = new Date(iso);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

/** "45 min", "3 h", "12 h 30 min". */
export function duration(minutes: number) {
	if (minutes < 60) return tr('{0} min', [minutes]);
	const h = Math.floor(minutes / 60), m = minutes % 60;
	return m ? tr('{0} h {1} min', [h, m]) : tr('{0} h', [h]);
}

/** Longer than this by car, "leave by" stops being useful: it's a trip. */
export const LONG_DRIVE_MINUTES = 6 * 60;

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const typeLabel: Record<string, string> = { game: 'Game', practice: 'Practice', tournament: 'Tournament', expo: 'Expo', event: 'Event' };

/** The event type in the sport's own words: a swim meet, a tennis match. */
export const eventTypeLabel = (type: string, sportId: string) => tr(type === 'game' ? sport(sportId).game : (typeLabel[type] ?? type));

/** Pieces for the programme-style day header: "TODAY" / "SAT" + "NOV 21". */
export function dayParts(iso: string) {
	const d = new Date(iso);
	const k = dayKey(iso);
	const rel = k === dayKey(new Date().toISOString()) ? tr('Today') : k === dayKey(new Date(Date.now() + 86400_000).toISOString()) ? tr('Tomorrow') : null;
	return {
		rel,
		weekday: d.toLocaleDateString(loc(), { weekday: 'long' }),
		date: d.toLocaleDateString(loc(), { month: 'short', day: 'numeric' })
	};
}

/** "10:30" and "AM" separately, for scoreboard-style times. */
export function timeParts(iso: string) {
	const parts = new Intl.DateTimeFormat(loc(), { hour: 'numeric', minute: '2-digit' }).formatToParts(new Date(iso));
	const period = parts.find((p) => p.type === 'dayPeriod')?.value ?? '';
	const clock = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
	return { clock, period };
}

/** Plain-text event details for a message: what, when, where, and the map link. */
export function eventShareText(e: { displayTitle: string; status: string; cancelReason: string | null; startsAt: string; endsAt: string; arriveAt: string | null; locationName: string | null; address: string | null; mapsUrl: string | null; notes: string | null }) {
	const lines = [e.displayTitle.replace(/^CANCELLED: /, '')];
	if (e.status === 'cancelled') lines.push(e.cancelReason ? tr("Cancelled: {0}", [e.cancelReason]) : tr("Cancelled"));
	lines.push(`${dateTime(e.startsAt)} – ${time(e.endsAt)}`);
	if (e.arriveAt) lines.push(tr("Arrive by {0}", [time(e.arriveAt)]));
	const where = [e.locationName, e.address].filter(Boolean).join(', ');
	if (where) lines.push(where);
	if (e.mapsUrl) lines.push(e.mapsUrl);
	if (e.notes) lines.push(e.notes);
	return lines.join('\n');
}
