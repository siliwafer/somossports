import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../scripts/seed.ts';
import { get, closeDb } from '../src/lib/server/db.ts';
import { GET, OPTIONS } from '../src/routes/api/v1/public/orgs/[slug]/+server.ts';

process.env.NODE_ENV = 'test';

const call = (handler: any, slug: string, method = 'GET') =>
	handler({ params: { slug }, locals: { user: null }, request: new Request(`https://somossports.com/api/v1/public/orgs/${slug}`, { method, headers: { origin: 'https://club.example' } }) }) as Promise<Response>;

before(async () => {
	await seed(':memory:');
});
after(async () => {
	await closeDb();
});

test('a published league page can be read from another website', async () => {
	const { slug } = (await get<{ slug: string }>('SELECT slug FROM organizations WHERE public = 1 AND slug IS NOT NULL'))!;
	const res = await call(GET, slug);
	assert.equal(res.status, 200);
	assert.equal(res.headers.get('access-control-allow-origin'), '*');
	assert.equal(res.headers.get('access-control-allow-credentials'), null);
	assert.match(res.headers.get('cache-control') ?? '', /public/);
	const body = await res.json();
	assert.equal(body.slug, slug);
	assert.ok(Array.isArray(body.leagues));
});

test('an unpublished or unknown page is still a 404, with CORS so the site can show its fallback', async () => {
	const res = await call(GET, 'no-such-club');
	assert.equal(res.status, 404);
	assert.equal(res.headers.get('access-control-allow-origin'), '*');
	assert.equal(res.headers.get('cache-control'), null);
});

test('preflight is answered', async () => {
	const res = await call(OPTIONS, 'anything', 'OPTIONS');
	assert.equal(res.status, 204);
	assert.match(res.headers.get('access-control-allow-methods') ?? '', /GET/);
});
