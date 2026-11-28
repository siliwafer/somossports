/**
 * A tiny PDF writer: US Letter pages with Helvetica text, lines, filled
 * rectangles and JPEG images. Enough for roster sheets, with no dependency.
 *
 * Coordinates are in points from the top-left (PDF's own origin is the
 * bottom-left; we flip). Text uses WinAnsi, so accents work; other
 * characters become "?".
 */


type Font = 'regular' | 'bold';
type Color = [number, number, number];

// Helvetica widths (per 1000 em) for 32..126, from the standard AFM metrics.
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELVB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

function winAnsi(s: string) {
	const out: number[] = [];
	for (const ch of s.normalize('NFC')) {
		const c = ch.codePointAt(0)!;
		if (c >= 32 && c <= 126) out.push(c);
		else if (c >= 160 && c <= 255) out.push(c);
		else if (c === 0x2019 || c === 0x2018) out.push(c === 0x2019 ? 0x92 : 0x91);
		else if (c === 0x201c || c === 0x201d) out.push(c === 0x201c ? 0x93 : 0x94);
		else if (c === 0x2013) out.push(0x96);
		else if (c === 0x2014) out.push(0x97);
		else if (c === 0x2022) out.push(0x95);
		else if (c === 0x2026) out.push(0x85);
		else if (c === 0x00b7) out.push(0xb7);
		else out.push(63);
	}
	return out;
}

export function textWidth(s: string, size: number, font: Font = 'regular') {
	const table = font === 'bold' ? HELVB : HELV;
	return winAnsi(s).reduce((w, c) => w + (c >= 32 && c <= 126 ? table[c - 32] : 556), 0) * (size / 1000);
}

/** Shorten to fit a width, with an ellipsis. */
export function fit(s: string, size: number, max: number, font: Font = 'regular') {
	if (textWidth(s, size, font) <= max) return s;
	let t = s;
	while (t.length > 1 && textWidth(`${t}…`, size, font) > max) t = t.slice(0, -1);
	return `${t.trimEnd()}…`;
}

const esc = (bytes: number[]) =>
	bytes.map((c) => (c === 40 || c === 41 || c === 92 ? `\\${String.fromCharCode(c)}` : c < 32 || c > 126 ? `\\${c.toString(8).padStart(3, '0')}` : String.fromCharCode(c))).join('');
const n = (v: number) => (Math.round(v * 100) / 100).toString();
const rgb = (c: Color) => c.map((v) => n(v / 255)).join(' ');

/** Width and height of a baseline JPEG, from its SOF marker. */
function jpegSize(b: Buffer): { w: number; h: number; comps: number } | null {
	if (b[0] !== 0xff || b[1] !== 0xd8) return null;
	let i = 2;
	while (i < b.length) {
		if (b[i] !== 0xff) return null;
		const m = b[i + 1];
		const len = b.readUInt16BE(i + 2);
		if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
			return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7), comps: b[i + 9] };
		}
		i += 2 + len;
	}
	return null;
}

export class Pdf {
	private pages: string[][] = [[]];
	private images: { data: Buffer; w: number; h: number; comps: number }[] = [];
	readonly width: number;
	readonly height: number;

	/** US Letter, portrait or landscape. */
	constructor(opts: { landscape?: boolean } = {}) {
		this.width = opts.landscape ? 792 : 612;
		this.height = opts.landscape ? 612 : 792;
	}

	private get ops() {
		return this.pages[this.pages.length - 1];
	}

	addPage() {
		this.pages.push([]);
	}

	get pageCount() {
		return this.pages.length;
	}

	text(s: string, x: number, y: number, opts: { size?: number; font?: Font; color?: Color; align?: 'left' | 'right' | 'center'; maxWidth?: number } = {}) {
		const size = opts.size ?? 10;
		const font = opts.font ?? 'regular';
		let str = opts.maxWidth ? fit(s, size, opts.maxWidth, font) : s;
		const w = textWidth(str, size, font);
		const left = opts.align === 'right' ? x - w : opts.align === 'center' ? x - w / 2 : x;
		this.ops.push(`BT /${font === 'bold' ? 'F2' : 'F1'} ${n(size)} Tf ${rgb(opts.color ?? [17, 24, 39])} rg ${n(left)} ${n(this.height - y)} Td (${esc(winAnsi(str))}) Tj ET`);
		str = '';
	}

	line(x1: number, y1: number, x2: number, y2: number, color: Color = [209, 213, 219], width = 0.5) {
		this.ops.push(`${rgb(color)} RG ${n(width)} w ${n(x1)} ${n(this.height - y1)} m ${n(x2)} ${n(this.height - y2)} l S`);
	}

	rect(x: number, y: number, w: number, h: number, fill: Color) {
		this.ops.push(`${rgb(fill)} rg ${n(x)} ${n(this.height - y - h)} ${n(w)} ${n(h)} re f`);
	}

	/** Draws a JPEG, cropped to a square and fitted in w×h. Returns false for anything else (PNGs are skipped). */
	image(data: Buffer, x: number, y: number, w: number, h: number) {
		const size = jpegSize(data);
		if (!size) return false;
		this.images.push({ data, ...size });
		const name = `Im${this.images.length}`;
		// Cover the box, centred, clipped to it.
		const scale = Math.max(w / size.w, h / size.h);
		const dw = size.w * scale;
		const dh = size.h * scale;
		this.ops.push(`q ${n(x)} ${n(this.height - y - h)} ${n(w)} ${n(h)} re W n ${n(dw)} 0 0 ${n(dh)} ${n(x - (dw - w) / 2)} ${n(this.height - y - h - (dh - h) / 2)} cm /${name} Do Q`);
		return true;
	}

	toBuffer(meta: { title?: string } = {}) {
		const objs: (string | Buffer)[] = [];
		const add = (o: string | Buffer) => objs.push(o) && objs.length;
		const catalog = add('');
		const pagesId = add('');
		const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
		const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
		const imgIds = this.images.map((im) =>
			add(
				Buffer.concat([
					Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.comps === 1 ? 'DeviceGray' : im.comps === 4 ? 'DeviceCMYK' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>\nstream\n`, 'latin1'),
					im.data,
					Buffer.from('\nendstream', 'latin1')
				])
			)
		);
		const xobj = imgIds.length ? `/XObject << ${imgIds.map((id, i) => `/Im${i + 1} ${id} 0 R`).join(' ')} >>` : '';
		const pageIds: number[] = [];
		for (const ops of this.pages) {
			const content = Buffer.from(ops.join('\n'), 'latin1');
			const cid = add(Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream', 'latin1')]));
			pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${this.width} ${this.height}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> ${xobj} >> /Contents ${cid} 0 R >>`));
		}
		objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
		objs[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((p) => `${p} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
		const info = add(`<< /Producer (Somos Sports) /Title (${esc(winAnsi(meta.title ?? 'Somos Sports'))}) >>`);

		const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
		let offset = parts[0].length;
		const offsets: number[] = [];
		objs.forEach((o, i) => {
			offsets.push(offset);
			const body = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), typeof o === 'string' ? Buffer.from(o, 'latin1') : o, Buffer.from('\nendobj\n', 'latin1')]);
			parts.push(body);
			offset += body.length;
		});
		const xref = [`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('');
		parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${offset}\n%%EOF\n`, 'latin1'));
		return Buffer.concat(parts);
	}
}
