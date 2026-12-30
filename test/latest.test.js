import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TEMPLATE_URL, VERSION, bundledTemplate, headHtml, headHtmlSync, headMeta, headTags, latestTemplate, resetTemplateCache, templateUrl, withHead, withHeadHtml,
} from '../src/index.js';

beforeEach(() => resetTemplateCache());

const remote = { renderer: 1, version: '9.9.9', sets: [{ hosts: ['a.test'], tags: [{ tag: 'meta', name: 'remote-verify', content: 'r1' }] }] };
const ok = (body) => async () => new Response(JSON.stringify(body), { status: 200 });

test('the built files match package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const json = JSON.parse(readFileSync(new URL('../template.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, pkg.version, 'run `npm run build`');
  assert.equal(json.version, pkg.version, 'run `npm run build`');
  assert.deepEqual(json, JSON.parse(JSON.stringify(bundledTemplate)), 'template.json is stale: run `npm run build`');
});

test('uses the fetched @latest template', async () => {
  const seen = [];
  const t = await latestTemplate({ fetch: async (url) => (seen.push(url), new Response(JSON.stringify(remote))) });
  assert.equal(t.version, '9.9.9');
  assert.deepEqual(seen, [TEMPLATE_URL]);
  assert.equal(await headHtml({ site: 'a.test' }), '<meta name="remote-verify" content="r1">');
  assert.deepEqual(await headTags({ site: 'a.test' }), [{ tag: 'meta', attrs: { name: 'remote-verify', content: 'r1' } }]);
  assert.deepEqual(await headMeta({ site: 'a.test' }), { 'remote-verify': 'r1' });
  assert.equal(await headHtml({ site: 'b.test' }), '');
});

test('a stale @latest edge cannot replace this install with an older template', async () => {
  const stale = { ...remote, version: '0.0.1' };
  assert.equal((await latestTemplate({ fetch: ok(stale) })).version, bundledTemplate.version);

  resetTemplateCache();
  assert.equal((await latestTemplate({ version: '0.0.1', fetch: ok(stale) })).version, '0.0.1');

  resetTemplateCache();
  const real = globalThis.fetch;
  globalThis.fetch = ok(stale);
  process.env.NEXT_RUNTIME = 'nodejs';
  try {
    assert.equal((await latestTemplate()).version, bundledTemplate.version);
  } finally {
    delete process.env.NEXT_RUNTIME;
    globalThis.fetch = real;
  }
});

test('caches within the ttl, then refreshes in the background', async () => {
  let calls = 0;
  const f = async () => (calls++, new Response(JSON.stringify({ ...remote, version: `9.9.${calls}` })));
  let now = 1000;
  const o = { fetch: f, now: () => now, ttlMs: 100 };
  assert.equal((await latestTemplate(o)).version, '9.9.1');
  now += 50;
  assert.equal((await latestTemplate(o)).version, '9.9.1');
  assert.equal(calls, 1);
  now += 100;
  // Past the ttl: the old copy answers this call while one refresh runs.
  assert.equal((await latestTemplate(o)).version, '9.9.1');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls, 2);
  assert.equal((await latestTemplate(o)).version, '9.9.2');
});

test('a broken CDN gives the bundled template and never throws', async () => {
  for (const f of [
    async () => new Response('nope', { status: 500 }),
    async () => new Response('{not json'),
    async () => new Response(JSON.stringify({ sets: 'x' })),
    async () => new Response(JSON.stringify({ ...remote, renderer: 99 })),
    async () => { throw new Error('offline'); },
  ]) {
    resetTemplateCache();
    assert.equal((await latestTemplate({ fetch: f })).version, bundledTemplate.version);
  }
});

test('bundled never fetches; a pinned version fetches its own immutable URL', async () => {
  let calls = 0;
  const f = async (url) => (calls++, new Response(JSON.stringify({ ...remote, version: String(url).includes('@0.5.0') ? '0.5.0' : '9.9.9' })));
  assert.equal((await latestTemplate({ version: 'bundled', fetch: f })).version, bundledTemplate.version);
  process.env.PROFULLSTACK_HEADERS_OFFLINE = '1';
  try {
    assert.equal((await latestTemplate({ fetch: f })).version, bundledTemplate.version);
  } finally {
    delete process.env.PROFULLSTACK_HEADERS_OFFLINE;
  }
  assert.equal(calls, 0);
  assert.equal(templateUrl('0.5.0'), 'https://cdn.jsdelivr.net/npm/@profullstack/headers@0.5.0/template.json');
  assert.throws(() => templateUrl('../../evil'), /bad template version/);
  assert.equal((await latestTemplate({ version: '0.5.0', fetch: f })).version, '0.5.0');
  process.env.PROFULLSTACK_HEADERS_VERSION = '0.5.0';
  try {
    resetTemplateCache();
    assert.equal((await latestTemplate({ fetch: f })).version, '0.5.0');
  } finally {
    delete process.env.PROFULLSTACK_HEADERS_VERSION;
  }
});

test('the bundled template carries the tags it was published for', () => {
  assert.match(headHtmlSync({ site: 'https://profullstack.com/' }), /^(?:<meta name="[a-z-]+-verify" content="[A-Za-z0-9]{20,}">)+$/);
  assert.equal(headHtmlSync({ site: 'https://not-one-of-ours.example/' }), '');
  // Every host in the bundled template is a name hostMatches accepts, and every tag renders.
  for (const set of bundledTemplate.sets) {
    assert.ok(set.hosts.length > 0);
    for (const h of set.hosts) assert.notEqual(headHtmlSync({ site: h === '*' ? 'x.test' : h.replace(/^\*\./, 'a.') }), '', h);
  }
});

test('withHeadHtml and withHead put the tags into a page', async () => {
  const opts = { site: 'a.test', template: remote };
  assert.equal(
    await withHeadHtml('<html><head></head><body></body></html>', opts),
    '<html><head><!--pfs-headers--><meta name="remote-verify" content="r1"><!--/pfs-headers--></head><body></body></html>',
  );
  const page = new Response('<html><head></head></html>', { status: 203, headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': '26', etag: '"x"', 'x-keep': '1' } });
  const out = await withHead(page, opts);
  assert.equal(out.status, 203);
  assert.equal(out.headers.get('x-keep'), '1');
  assert.equal(out.headers.get('content-length'), null);
  assert.equal(out.headers.get('etag'), null);
  assert.ok((await out.text()).includes('remote-verify'));
  // Not HTML, already compressed, or nothing to add: the very same Response comes back.
  const json = new Response('{}', { headers: { 'content-type': 'application/json' } });
  assert.equal(await withHead(json, opts), json);
  const gz = new Response('x', { headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' } });
  assert.equal(await withHead(gz, opts), gz);
  const none = new Response('<head></head>', { headers: { 'content-type': 'text/html' } });
  assert.equal(await withHead(none, { site: 'b.test', template: remote }), none);
});
