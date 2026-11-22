import { sport } from './sports.ts';
const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });

/** Local YYYY-MM-DD for grouping. */
export const dayKey = (iso: string) => dayKeyFmt.format(new Date(iso));

export function dayLabel(iso: string) {
	const d = new Date(iso);
	const today = dayKey(new Date().toISOString());
	const tomorrow = dayKey(new Date(Date.now() + 86400_000).toISOString());
	const k = dayKey(iso);
	const rest = d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
	if (k === today) return `Today · ${rest}`;
	if (k === tomorrow) return `Tomorrow · ${rest}`;
	return rest;
}

export const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
export const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
export const dateTime = (iso: string) => `${shortDate(iso)}, ${time(iso)}`;

export function ago(iso: string) {
	const s = (Date.now() - Date.parse(iso)) / 1000;
	if (s < 60) return 'just now';
	if (s < 3600) return `${Math.floor(s / 60)}m ago`;
	if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
	if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
	return shortDate(iso);
}

/** Value for <input type="datetime-local"> in the viewer's timezone. */
export function toLocalInput(iso: string | null) {
	if (!iso) return '';
	const d = new Date(iso);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const typeLabel: Record<string, string> = { game: 'Game', practice: 'Practice', tournament: 'Tournament', expo: 'Expo', event: 'Event' };

/** The event type in the sport's own words: a swim meet, a tennis match. */
export const eventTypeLabel = (type: string, sportId: string) => (type === 'game' ? sport(sportId).game : (typeLabel[type] ?? type));

/** Pieces for the programme-style day header: "TODAY" / "SAT" + "NOV 21". */
export function dayParts(iso: string) {
	const d = new Date(iso);
	const k = dayKey(iso);
	const rel = k === dayKey(new Date().toISOString()) ? 'Today' : k === dayKey(new Date(Date.now() + 86400_000).toISOString()) ? 'Tomorrow' : null;
	return {
		rel,
		weekday: d.toLocaleDateString(undefined, { weekday: 'long' }),
		date: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
	};
}

/** "10:30" and "AM" separately, for scoreboard-style times. */
export function timeParts(iso: string) {
	const parts = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).formatToParts(new Date(iso));
	const period = parts.find((p) => p.type === 'dayPeriod')?.value ?? '';
	const clock = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
	return { clock, period };
}
