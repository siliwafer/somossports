/**
 * Seating-chart geometry shared by the chart editor and the server.
 * Points are fractions (0..1) of the chart image's width and height.
 */
import type { ChartPoint } from './types.ts';

export interface SeatSpec {
	row: string;
	seat: string;
	x: number;
	y: number;
	accessible?: boolean;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const round = (n: number) => Math.round(n * 1e5) / 1e5;
const lerp = (a: ChartPoint, b: ChartPoint, t: number): ChartPoint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The i-th label after `start`: A → B … Z → AA, or 1 → 2 for numbers. */
export function nextLabel(start: string, i: number): string {
	const s = start.trim() || 'A';
	if (/^\d+$/.test(s)) return String(Number(s) + i);
	if (/^[A-Za-z]+$/.test(s)) {
		const upper = s === s.toUpperCase();
		let n = 0;
		for (const c of s.toUpperCase()) n = n * 26 + (c.charCodeAt(0) - 64);
		n += i;
		let out = '';
		while (n > 0) {
			const r = (n - 1) % 26;
			out = String.fromCharCode(65 + r) + out;
			n = Math.floor((n - 1) / 26);
		}
		return upper ? out : out.toLowerCase();
	}
	return i === 0 ? s : `${s}${i + 1}`;
}

/** Seat numbers for a row: `count` numbers from `first`, every `step` (2 for odd/even sides). */
export function seatNumbers(count: number, first = 1, step = 1) {
	return Array.from({ length: count }, (_, i) => String(first + i * step));
}

/** `count` seats evenly spaced from `from` to `to` (both ends included). */
export function rowSeats(row: string, from: ChartPoint, to: ChartPoint, count: number, opts: { firstSeat?: number; step?: number; reverse?: boolean } = {}): SeatSpec[] {
	const n = Math.max(0, Math.floor(count));
	const labels = seatNumbers(n, opts.firstSeat ?? 1, opts.step ?? 1);
	if (opts.reverse) labels.reverse();
	return labels.map((seat, i) => {
		const p = lerp(from, to, n === 1 ? 0.5 : i / (n - 1));
		return { row, seat, x: round(clamp01(p[0])), y: round(clamp01(p[1])) };
	});
}

/**
 * A block of rows inside a four-cornered area: corners are front-left, front-right,
 * back-right, back-left (row one runs along the front edge). Seats sit in the
 * middle of their cells, so a block drawn over a section fills it neatly.
 */
export function blockSeats(
	corners: [ChartPoint, ChartPoint, ChartPoint, ChartPoint],
	rows: number,
	perRow: number,
	opts: { firstRow?: string; firstSeat?: number; step?: number; reverse?: boolean } = {}
): SeatSpec[] {
	const [fl, fr, br, bl] = corners;
	const out: SeatSpec[] = [];
	const R = Math.max(0, Math.floor(rows));
	const S = Math.max(0, Math.floor(perRow));
	for (let r = 0; r < R; r++) {
		const t = (r + 0.5) / R;
		const left = lerp(fl, bl, t);
		const right = lerp(fr, br, t);
		const label = nextLabel(opts.firstRow ?? 'A', r);
		const labels = seatNumbers(S, opts.firstSeat ?? 1, opts.step ?? 1);
		if (opts.reverse) labels.reverse();
		for (let s = 0; s < S; s++) {
			const p = lerp(left, right, (s + 0.5) / S);
			out.push({ row: label, seat: labels[s], x: round(clamp01(p[0])), y: round(clamp01(p[1])) });
		}
	}
	return out;
}

/** Four corners for a block: the polygon itself if it has four points, else its bounding box. */
export function blockCorners(points: ChartPoint[]): [ChartPoint, ChartPoint, ChartPoint, ChartPoint] {
	if (points.length === 4) return points as [ChartPoint, ChartPoint, ChartPoint, ChartPoint];
	const xs = points.map((p) => p[0]);
	const ys = points.map((p) => p[1]);
	const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	return [
		[x0, y0],
		[x1, y0],
		[x1, y1],
		[x0, y1]
	];
}

/** Is the point inside the polygon (even-odd rule)? */
export function inPolygon(p: ChartPoint, poly: ChartPoint[]) {
	let inside = false;
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const [xi, yi] = poly[i];
		const [xj, yj] = poly[j];
		if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
	}
	return inside;
}

/** Where to put a section's name: the average of its points. */
export function centroid(poly: ChartPoint[]): ChartPoint {
	if (!poly.length) return [0.5, 0.5];
	return [poly.reduce((a, p) => a + p[0], 0) / poly.length, poly.reduce((a, p) => a + p[1], 0) / poly.length];
}

/** Section colors the editor offers. */
export const SECTION_COLORS = ['#2f6fde', '#e0592a', '#1f9d6b', '#8a4fd8', '#d4a017', '#d63c6a', '#3aa6b9', '#6b7280'];
