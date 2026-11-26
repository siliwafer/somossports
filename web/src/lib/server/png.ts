/**
 * Tiny raster images with no dependency: filled polygons and rectangles saved
 * as PNG (the demo venue chart, wallet pass icons), plus CRC-32 for PNG and zip.
 */
import { deflateSync } from 'node:zlib';
import type { ChartPoint } from '../types.ts';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
export function crc32(buf: Buffer) {
	let c = ~0;
	for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
	return ~c >>> 0;
}
const crc = crc32;

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** A small raster: filled polygons and rectangles, saved as PNG. */
export class Canvas {
	px: Buffer;
	w: number;
	h: number;
	constructor(w: number, h: number, bg: string) {
		this.w = w;
		this.h = h;
		this.px = Buffer.alloc(w * h * 3);
		const [r, g, b] = hex(bg);
		for (let i = 0; i < w * h; i++) this.px.set([r, g, b], i * 3);
	}
	poly(points: ChartPoint[], color: string) {
		const [r, g, b] = hex(color);
		const pts = points.map(([x, y]) => [x * this.w, y * this.h]);
		const ys = pts.map((p) => p[1]);
		for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(this.h - 1, Math.ceil(Math.max(...ys))); y++) {
			const xs: number[] = [];
			for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
				const [xi, yi] = pts[i];
				const [xj, yj] = pts[j];
				if (yi > y + 0.5 !== yj > y + 0.5) xs.push(xi + ((y + 0.5 - yi) * (xj - xi)) / (yj - yi));
			}
			xs.sort((a, b) => a - b);
			for (let k = 0; k + 1 < xs.length; k += 2)
				for (let x = Math.max(0, Math.round(xs[k])); x < Math.min(this.w, Math.round(xs[k + 1])); x++) this.px.set([r, g, b], (y * this.w + x) * 3);
		}
	}
	rect(x0: number, y0: number, x1: number, y1: number, color: string) {
		this.poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], color);
	}
	/** An outline of a rectangle, `t` pixels thick. */
	frame(x0: number, y0: number, x1: number, y1: number, t: number, color: string) {
		const tx = t / this.w;
		const ty = t / this.h;
		this.rect(x0, y0, x1, y0 + ty, color);
		this.rect(x0, y1 - ty, x1, y1, color);
		this.rect(x0, y0, x0 + tx, y1, color);
		this.rect(x1 - tx, y0, x1, y1, color);
	}
	png() {
		const chunk = (type: string, data: Buffer) => {
			const out = Buffer.alloc(12 + data.length);
			out.writeUInt32BE(data.length, 0);
			out.write(type, 4, 'ascii');
			data.copy(out, 8);
			out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
			return out;
		};
		const ihdr = Buffer.alloc(13);
		ihdr.writeUInt32BE(this.w, 0);
		ihdr.writeUInt32BE(this.h, 4);
		ihdr[8] = 8;
		ihdr[9] = 2;
		const raw = Buffer.alloc((this.w * 3 + 1) * this.h);
		for (let y = 0; y < this.h; y++) this.px.copy(raw, y * (this.w * 3 + 1) + 1, y * this.w * 3, (y + 1) * this.w * 3);
		return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
	}
}
