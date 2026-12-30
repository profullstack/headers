import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/profullstack-headers.js', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: { ...process.env, PROFULLSTACK_HEADERS_OFFLINE: '1' } });

test('html, tags and hosts print from the template', () => {
  const html = run('html', '--site', 'https://profullstack.com/');
  assert.equal(html.status, 0, html.stderr);
  assert.match(html.stdout, /^(?:<meta name="[a-z-]+-verify" content="[^"]+">)+\n$/);
  assert.equal(JSON.parse(run('tags', '--site', 'profullstack.com').stdout)[0].tag, 'meta');
  assert.ok(run('hosts').stdout.split('\n').includes('pit.world'));
});

test('inject writes the tags into static pages, once', () => {
  const d = mkdtempSync(join(tmpdir(), 'pfs-headers-'));
  try {
    const f = join(d, 'index.html');
    writeFileSync(f, '<!doctype html><html><head><title>x</title></head><body></body></html>');
    assert.equal(run('inject', '--site', 'profullstack.com', f).status, 0);
    const once = readFileSync(f, 'utf8');
    assert.match(once, /<title>x<\/title><!--pfs-headers-->(?:<meta name="[a-z-]+-verify"[^>]+>)+<!--\/pfs-headers--><\/head>/);
    const again = run('inject', '--site', 'profullstack.com', f);
    assert.match(again.stderr, /unchanged/);
    assert.equal(readFileSync(f, 'utf8'), once);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test('bad usage exits non-zero with a reason', () => {
  assert.equal(run().status, 2);
  const noSite = run('html');
  assert.equal(noSite.status, 1);
  assert.match(noSite.stderr, /--site is required/);
  assert.match(run('html', '--site', 'x.test', '--nope').stderr, /unknown option --nope/);
  assert.match(run('frobnicate', '--site', 'x.test').stderr, /unknown command/);
});
