/** $85 or $12.50 */
export const money = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

/** "12.50" → 1250, or null. */
export function toCents(v: string | number): number | null {
	const n = Math.round(Number(String(v).replace(/[$,\s]/g, '')) * 100);
	return Number.isFinite(n) && n > 0 ? n : null;
}
