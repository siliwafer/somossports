/**
 * Spanish and Chinese for every app, from one catalog.
 *
 *   npm run i18n          copy es.json / zh.json to the iOS and Android apps, and list
 *                         strings used by any app that have no translation yet
 *
 * Keys are the English text. Web: tr('…') in components, t('…') / tl('…') on the server.
 * iOS and Android: tr("…"). `{0}` marks a value filled in at runtime.
 */
import { readFileSync, readdirSync, statSync, copyFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const web = resolve(import.meta.dirname, '..');
const root = resolve(web, '..');
const catalogs = { es: JSON.parse(readFileSync(join(web, 'src/lib/i18n/es.json'), 'utf8')), zh: JSON.parse(readFileSync(join(web, 'src/lib/i18n/zh.json'), 'utf8')) };

const targets = [join(root, 'ios/SomosSports/Resources/i18n'), join(root, 'android/app/src/main/assets/i18n')];
for (const dir of targets) {
	mkdirSync(dir, { recursive: true });
	for (const l of ['es', 'zh']) copyFileSync(join(web, `src/lib/i18n/${l}.json`), join(dir, `${l}.json`));
}

function* files(dir: string, ext: string[]): Generator<string> {
	for (const name of readdirSync(dir)) {
		if (name === 'node_modules' || name === 'build' || name.startsWith('.')) continue;
		const p = join(dir, name);
		if (statSync(p).isDirectory()) yield* files(p, ext);
		else if (ext.some((e) => p.endsWith(e))) yield p;
	}
}

const used = new Map<string, string>();
const scan = (dir: string, ext: string[], re: RegExp) => {
	for (const f of files(dir, ext)) {
		for (const m of readFileSync(f, 'utf8').matchAll(re)) {
			try {
				used.set(JSON.parse(`"${m[1].replace(/\\'/g, "'").replace(/"/g, '\\"')}"`), f.replace(root + '/', ''));
			} catch {
				/* not a plain literal */
			}
		}
	}
};
scan(join(web, 'src'), ['.svelte', '.ts'], /\b(?:tr|tl|tt|t|L)\(\s*"((?:[^"\\]|\\.)*)"/g);
scan(join(web, 'src'), ['.svelte', '.ts'], /\b(?:tr|tl|tt|t|L)\(\s*'((?:[^'\\]|\\.)*)'/g);
scan(join(root, 'ios/SomosSports'), ['.swift'], /\btr\("((?:[^"\\]|\\.)*)"/g);
scan(join(root, 'android/app/src/main/java'), ['.kt'], /\btr\("((?:[^"\\]|\\.)*)"/g);
// Plural pairs, trn(n, "1 player", "{0} players"), and either side of tr(cond ? "a" : "b").
const Q = '"((?:[^"\\\\]|\\\\.)*)"', SKIP = '"(?:[^"\\\\]|\\\\.)*"';
for (const [dir, ext] of [[join(root, 'ios/SomosSports'), '.swift'], [join(root, 'android/app/src/main/java'), '.kt']] as const) {
	scan(dir, [ext], new RegExp(`\\btrn\\([^,"]+,\\s*${Q}`, 'g'));
	scan(dir, [ext], new RegExp(`\\btrn\\([^,"]+,\\s*${SKIP},\\s*${Q}`, 'g'));
	scan(dir, [ext], new RegExp(`\\btr\\([^()"]*(?:"[^"]*"[^()"]*)*\\?\\s*${Q}`, 'g'));
	scan(dir, [ext], new RegExp(`\\btr\\([^()"]*(?:"[^"]*"[^()"]*)*\\?\\s*${SKIP}\\s*:\\s*${Q}`, 'g'));
}

let missing = 0;
for (const [key, where] of used) {
	if (!/\p{L}{2}/u.test(key.replace(/\{\d+\}/g, ''))) continue;
	for (const l of ['es', 'zh'] as const) {
		if (!(key in catalogs[l])) {
			missing++;
			console.log(`${l} missing: ${JSON.stringify(key)}  (${where})`);
		}
	}
}
console.log(`${used.size} strings in use; ${Object.keys(catalogs.es).length} translated; ${missing} missing. Catalogs copied to iOS and Android.`);

