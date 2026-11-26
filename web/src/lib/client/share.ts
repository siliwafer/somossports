/**
 * Share through the device's own share sheet (Messages, Mail, WhatsApp, AirDrop…) when the
 * browser offers one, and copy to the clipboard when it doesn't.
 *
 * Browsers only expose `navigator.share` on secure pages (https or localhost), so on a plain
 * http address — a phone hitting a laptop's LAN IP, say — this falls back to copying.
 */
export type ShareData = { title?: string; text?: string; url?: string };
export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

/** True when tapping share will open the system sheet rather than copy. */
export function canShareNatively(data: ShareData = { text: 'x' }): boolean {
	if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
	try {
		return navigator.canShare ? navigator.canShare(data) : true;
	} catch {
		return false;
	}
}

/** Call straight from a click handler: the share sheet needs the tap's user activation. */
export async function shareOrCopy(data: ShareData): Promise<ShareResult> {
	if (canShareNatively(data)) {
		try {
			await navigator.share(data);
			return 'shared';
		} catch (err) {
			// Closing the sheet rejects with AbortError. Anything else (blocked, no targets): copy instead.
			if ((err as DOMException)?.name === 'AbortError') return 'cancelled';
		}
	}
	const copy = [data.text, data.url && !data.text?.includes(data.url) ? data.url : ''].filter(Boolean).join('\n');
	try {
		await navigator.clipboard.writeText(copy);
		return 'copied';
	} catch {
		return 'failed';
	}
}
