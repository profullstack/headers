#!/usr/bin/env node
// profullstack-headers: the shared <head> tags from a shell.
//
//   profullstack-headers html   --site https://example.com/            print the site's tags
//   profullstack-headers tags   --site https://example.com/            the same as JSON
//   profullstack-headers inject --site https://example.com/ a.html...  write them into static pages
//   profullstack-headers hosts                                         every host the template names
//
//   --template-version <v>   '0.1.0' pins a release, 'bundled' never fetches (default: latest)
//   --template-url <url>     a template somewhere else
import { readFileSync, writeFileSync } from 'node:fs';
import { headHtml, headTags, injectHead, latestTemplate } from '../src/index.js';

const USAGE = readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 11).map((l) => l.replace(/^\/\/ ?/, '')).join('\n');

function parse(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--site') out.site = argv[++i];
    else if (a === '--template-version') out.version = argv[++i];
    else if (a === '--template-url') out.templateUrl = argv[++i];
    else if (a === '-h' || a === '--help') out.help = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else out._.push(a);
  }
  return out;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const o = parse(rest);
  if (!cmd || o.help || cmd === 'help') {
    console.log(USAGE);
    return cmd || o.help ? 0 : 2;
  }
  const opts = { site: o.site, version: o.version, templateUrl: o.templateUrl };
  if (cmd === 'hosts') {
    const t = await latestTemplate({ version: o.version, url: o.templateUrl });
    const hosts = new Set((t.sets ?? []).flatMap((s) => (Array.isArray(s.hosts) ? s.hosts : [])));
    console.log([...hosts].sort().join('\n'));
    return 0;
  }
  if (!o.site) throw new Error('--site is required (e.g. --site https://example.com/)');
  if (cmd === 'html') {
    console.log(await headHtml(opts));
    return 0;
  }
  if (cmd === 'tags') {
    console.log(JSON.stringify(await headTags(opts), null, 2));
    return 0;
  }
  if (cmd === 'inject') {
    if (!o._.length) throw new Error('inject: name at least one HTML file');
    const tags = await headHtml(opts);
    for (const file of o._) {
      const before = readFileSync(file, 'utf8');
      const after = injectHead(before, tags);
      if (after !== before) writeFileSync(file, after);
      console.error(`${after !== before ? 'updated' : 'unchanged'} ${file}`);
    }
    return 0;
  }
  throw new Error(`unknown command ${cmd}`);
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(`profullstack-headers: ${e.message}`);
    process.exit(1);
  },
);
