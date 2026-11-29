import { test } from 'node:test';
import assert from 'node:assert/strict';
import { devToolsOn } from '../src/lib/server/devtools.ts';

test('dev tools only on a test server that asks for them, never on somossports.com', () => {
	const keep = { ...process.env };
	try {
		const set = (vars: Record<string, string | undefined>) => {
			for (const k of ['SOMOSSPORTS_DEV_TOOLS', 'PUBLIC_BASE_URL', 'ORIGIN']) delete process.env[k];
			Object.assign(process.env, vars);
		};
		set({ PUBLIC_BASE_URL: 'https://somossports.siliwafer.dev' });
		assert.equal(devToolsOn(), false, 'off unless switched on');
		set({ SOMOSSPORTS_DEV_TOOLS: 'yes', PUBLIC_BASE_URL: 'https://somossports.siliwafer.dev' });
		assert.equal(devToolsOn(), true);
		for (const base of ['https://somossports.com', 'https://www.somossports.com/', 'https://SomosSports.com'])
			set({ SOMOSSPORTS_DEV_TOOLS: 'yes', PUBLIC_BASE_URL: base }), assert.equal(devToolsOn(), false, base);
		set({ SOMOSSPORTS_DEV_TOOLS: 'yes', PUBLIC_BASE_URL: 'https://somossports.siliwafer.dev', ORIGIN: 'https://somossports.com' });
		assert.equal(devToolsOn(), false, 'either address being production is enough to refuse');
	} finally {
		process.env = keep;
	}
});
