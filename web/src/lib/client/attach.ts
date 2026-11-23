/** Chat attachments in the browser: reading files to send, and finding links in message text. */

export interface Pending {
	name: string;
	/** base64, no data: prefix */
	data: string;
	/** data: URL for a thumbnail, photos only */
	preview: string | null;
	size: number;
}

/** Documents the server accepts, for the file picker. */
export const ACCEPT = 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.pages,.numbers,.key,.txt,.csv,.rtf,.zip';

const readAsDataUrl = (blob: Blob) =>
	new Promise<string>((resolve, reject) => {
		const r = new FileReader();
		r.onload = () => resolve(String(r.result));
		r.onerror = () => reject(r.error);
		r.readAsDataURL(blob);
	});

/** Photos are scaled down to 1600 px and sent as JPEG (GIFs stay as they are, to keep animation). */
async function shrink(file: File): Promise<Blob> {
	if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
	try {
		const bmp = await createImageBitmap(file);
		const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(bmp.width * scale);
		canvas.height = Math.round(bmp.height * scale);
		canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
		return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', 0.85));
	} catch {
		return file;
	}
}

export async function readFiles(files: FileList | File[]): Promise<Pending[]> {
	const out: Pending[] = [];
	for (const file of Array.from(files)) {
		const photo = file.type.startsWith('image/');
		const blob = await shrink(file);
		const url = await readAsDataUrl(blob);
		const name = photo && blob !== file ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name;
		out.push({ name, data: url.slice(url.indexOf(',') + 1), preview: photo ? url : null, size: blob.size });
	}
	return out;
}

export function fileSize(bytes: number) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export type Part = { text: string; href?: string; internal?: boolean };

/** Splits message text into plain text and links. Links to this site become in-app links. */
export function linkify(text: string, origin: string): Part[] {
	const parts: Part[] = [];
	let last = 0;
	for (const m of text.matchAll(/\bhttps?:\/\/[^\s<>"'`]+/gi)) {
		const raw = m[0].replace(/[.,!?;:)\]}]+$/, '');
		const start = m.index!;
		if (start > last) parts.push({ text: text.slice(last, start) });
		let href = raw;
		let internal = false;
		try {
			const u = new URL(raw);
			if (u.origin === origin) {
				href = u.pathname + u.search + u.hash;
				internal = true;
			}
		} catch {
			/* leave as text */
		}
		parts.push({ text: raw, href, internal });
		last = start + raw.length;
	}
	if (last < text.length) parts.push({ text: text.slice(last) });
	return parts;
}
