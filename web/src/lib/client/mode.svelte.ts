/**
 * Organizer mode: when set, Today and Schedule show one of your
 * organizations (its games on every field) instead of your family's day.
 * Remembered on this device.
 */
const KEY = 'tl.orgMode';

export const mode = $state({ orgId: '' });

export function loadMode(validOrgIds: string[]) {
	try {
		const saved = localStorage.getItem(KEY) ?? '';
		mode.orgId = validOrgIds.includes(saved) ? saved : '';
	} catch {
		mode.orgId = '';
	}
}

export function setMode(orgId: string) {
	mode.orgId = orgId;
	try {
		localStorage.setItem(KEY, orgId);
	} catch {
		/* private browsing: still works for this visit */
	}
}
