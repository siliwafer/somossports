/**
 * Test tools on a deployed server (the /dev page: demo accounts, the email inbox, pushes, and a
 * reseed relative to now). Local development always has them. A deployed server has them only
 * with SOMOSSPORTS_DEV_TOOLS=yes, and never when it is somossports.com, whatever its settings.
 * Even then the page is for Somos Sports staff only (see routes/dev).
 */
export function devToolsOn(): boolean {
	if (process.env.SOMOSSPORTS_DEV_TOOLS !== 'yes') return false;
	const base = `${process.env.PUBLIC_BASE_URL ?? ''} ${process.env.ORIGIN ?? ''}`;
	return !/(^|[/.\s])somossports\.com\b/i.test(base);
}

/** The last demo reseed started from /dev: it runs in the background (a minute or so on Postgres). */
export const reseedState: { running: boolean; startedAt: string | null; finishedAt: string | null; seconds: number | null; error: string | null } = {
	running: false,
	startedAt: null,
	finishedAt: null,
	seconds: null,
	error: null
};

/** Start a reseed unless one is running. `job` wipes the database and loads the demo data. */
export function startReseed(job: () => Promise<unknown>) {
	if (reseedState.running) return false;
	const t0 = Date.now();
	Object.assign(reseedState, { running: true, startedAt: new Date(t0).toISOString(), finishedAt: null, seconds: null, error: null });
	void job()
		.then(() => (reseedState.error = null))
		.catch((err) => {
			console.error('[dev] reseed failed', err);
			reseedState.error = err instanceof Error ? err.message : String(err);
		})
		.finally(() => Object.assign(reseedState, { running: false, finishedAt: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000) }));
	return true;
}
