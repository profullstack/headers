import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostMatches, injectHead, renderHead, renderTag, sanitizeTag, siteHost, tagsFor } from '../src/render.js';

const T = {
  renderer: 1,
  sets: [
    { id: 'a', hosts: ['example.com', '*.pit.world'], tags: [{ tag: 'meta', name: 'a-verify', content: 'tok_1' }] },
    { id: 'all', hosts: ['*'], tags: [{ tag: 'link', rel: 'me', href: 'https://social.example/@us' }] },
    { id: 'dup', hosts: ['example.com'], tags: [{ tag: 'meta', name: 'a-verify', content: 'tok_1' }, { tag: 'meta', property: 'fb:pages', content: '123' }] },
  ],
};

test('a site gets the tags of every set that names it, each once, in order', () => {
  assert.equal(
    renderHead(T, { site: 'https://example.com/some/page' }),
    '<meta name="a-verify" content="tok_1"><link rel="me" href="https://social.example/@us"><meta property="fb:pages" content="123">',
  );
  assert.equal(renderHead(T, { site: 'other.test' }), '<link rel="me" href="https://social.example/@us">');
  assert.equal(renderHead({ sets: [T.sets[0]] }, { site: 'other.test' }), '');
});

test('site may be a URL or a host; www gets what the apex gets', () => {
  assert.equal(siteHost('HTTPS://Example.COM:8443/x?y'), 'example.com');
  assert.equal(siteHost('example.com'), 'example.com');
  assert.throws(() => siteHost(''), /site.*required/);
  assert.ok(renderHead(T, { site: 'www.example.com' }).includes('a-verify'));
});

test('host patterns: exact, wildcard below a name, and everything', () => {
  assert.ok(hostMatches('example.com', 'example.com'));
  assert.ok(!hostMatches('example.com', 'a.example.com'));
  assert.ok(hostMatches('*.pit.world', 'a.pit.world'));
  assert.ok(hostMatches('*.pit.world', 'a.b.pit.world'));
  assert.ok(!hostMatches('*.pit.world', 'pit.world'));
  assert.ok(!hostMatches('*.pit.world', 'notpit.world'));
  assert.ok(hostMatches('*', 'anything.test'));
  // Not a pattern language: anything else never matches.
  for (const bad of ['*.', 'exa*mple.com', '.*', 'a b.com', '', 'example.com/x', '*.*.com']) assert.ok(!hostMatches(bad, 'example.com'), bad);
});

test('only inert meta and link forms render', () => {
  assert.deepEqual(sanitizeTag({ tag: 'meta', name: 'google-site-verification', content: 'abc_DEF-123=' }), {
    tag: 'meta',
    attrs: { name: 'google-site-verification', content: 'abc_DEF-123=' },
  });
  assert.equal(renderTag(sanitizeTag({ tag: 'meta', name: 'p:domain_verify', content: 'f00' })), '<meta name="p:domain_verify" content="f00">');
  const refused = [
    { tag: 'script', src: 'https://evil.test/x.js' },
    { tag: 'style', css: 'body{display:none}' },
    { tag: 'meta', 'http-equiv': 'refresh', content: '0;url=https://evil.test/' },
    { tag: 'meta', name: 'robots', content: 'noindex' },
    { tag: 'meta', name: 'Robots', content: 'noindex' },
    { tag: 'meta', name: 'googlebot', content: 'noindex' },
    { tag: 'meta', name: 'referrer', content: 'unsafe-url' },
    { tag: 'meta', name: 'viewport', content: 'width=1' },
    { tag: 'meta', property: 'og:image', content: 'https://evil.test/x.png' },
    { tag: 'meta', property: 'twitter:card', content: 'summary' },
    { tag: 'meta', name: 'x', property: 'y', content: 'z' },
    { tag: 'meta', name: 'x' },
    { tag: 'meta', name: 'x', content: '' },
    { tag: 'meta', name: 'x', content: 'a"><script>alert(1)</script>' },
    { tag: 'meta', name: 'x', content: "a' onload='x" },
    { tag: 'meta', name: 'x', content: 'a&b' },
    { tag: 'meta', name: 'x', content: '$host' },
    { tag: 'meta', name: 'x', content: 'a\\b' },
    { tag: 'meta', name: 'x', content: 'a\nb' },
    { tag: 'meta', name: 'x', content: 'a'.repeat(513) },
    { tag: 'meta', name: 'x" onerror="y', content: 'z' },
    { tag: 'meta', name: 'x y', content: 'z' },
    { tag: 'link', rel: 'stylesheet', href: 'https://evil.test/x.css' },
    { tag: 'link', rel: 'canonical', href: 'https://evil.test/' },
    { tag: 'link', rel: 'preload', href: 'https://evil.test/x.js' },
    { tag: 'link', rel: 'manifest', href: 'https://evil.test/m.json' },
    { tag: 'link', rel: 'me', href: 'http://plain.test/' },
    { tag: 'link', rel: 'me', href: 'javascript:alert(1)' },
    { tag: 'link', rel: 'me', href: '//evil.test/' },
    { tag: 'link', rel: 'me', href: 'https://ok.test/', title: 'a"b' },
    null,
    'meta',
    42,
  ];
  for (const t of refused) assert.equal(sanitizeTag(t), null, JSON.stringify(t));
  assert.deepEqual(sanitizeTag({ tag: 'link', rel: 'ME', href: 'https://ok.test/@a', type: 'text/html', title: 'Us' }).attrs, {
    rel: 'me',
    href: 'https://ok.test/@a',
    type: 'text/html',
    title: 'Us',
  });
});

test('a refused tag is dropped and the rest of its set still renders', () => {
  const t = { sets: [{ hosts: ['*'], tags: [{ tag: 'meta', name: 'robots', content: 'noindex' }, { tag: 'meta', name: 'ok', content: '1' }] }] };
  assert.deepEqual(tagsFor(t, { site: 'a.test' }), [{ tag: 'meta', attrs: { name: 'ok', content: '1' } }]);
});

test('a broken template renders nothing instead of throwing', () => {
  for (const t of [null, {}, { sets: 'x' }, { sets: [null, 1, { hosts: 'example.com', tags: [] }, { hosts: ['*'] }] }]) {
    assert.equal(renderHead(t, { site: 'example.com' }), '');
  }
});

test('injectHead puts the tags in the head and replaces its own earlier block', () => {
  const tags = '<meta name="a" content="1">';
  const B = (t) => `<!--pfs-headers-->${t}<!--/pfs-headers-->`;
  const doc = '<!doctype html><html><head><title>x</title></head><body><p>hi</p></body></html>';
  const once = injectHead(doc, tags);
  assert.equal(once, `<!doctype html><html><head><title>x</title>${B(tags)}</head><body><p>hi</p></body></html>`);
  assert.equal(injectHead(once, tags), once);
  assert.equal(injectHead(once, '<meta name="a" content="2">'), once.replace('content="1"', 'content="2"'));
  assert.equal(injectHead(once, ''), doc);
  assert.equal(injectHead(doc, ''), doc);
  // </HEAD > in capitals, and only the first one counts.
  assert.equal(injectHead('<HEAD></HEAD ><body></head>', tags), `<HEAD>${B(tags)}</HEAD ><body></head>`);
});

test('injectHead on a page with no </head> still lands in the head', () => {
  const tags = '<meta name="a" content="1">';
  const B = `<!--pfs-headers-->${tags}<!--/pfs-headers-->`;
  assert.equal(injectHead('<html><head lang="en"><title>x</title><body>', tags), `<html><head lang="en">${B}<title>x</title><body>`);
  assert.equal(injectHead('<!doctype html><meta charset=utf-8><title>x</title><h1>hi', tags), `<!doctype html><meta charset=utf-8>${B}<title>x</title><h1>hi`);
  assert.equal(injectHead('<!DOCTYPE html><h1>hi', tags), `<!DOCTYPE html>${B}<h1>hi`);
  assert.equal(injectHead('<h1>hi', tags), `${B}<h1>hi`);
  // <header> is not <head>.
  assert.equal(injectHead('<!doctype html><header>x</header>', tags), `<!doctype html>${B}<header>x</header>`);
});
