// Writes template.json (what the CDN serves as @latest) and src/version.js from package.json.
// version.js is a plain module, so no runtime or bundler has to import JSON to know the version.
import { writeFileSync } from 'node:fs';
import template from '../src/template.js';
import pkg from '../package.json' with { type: 'json' };

writeFileSync(new URL('../template.json', import.meta.url), JSON.stringify({ ...template, version: pkg.version }, null, 2) + '\n');
writeFileSync(new URL('../src/version.js', import.meta.url), `// Written by scripts/build-json.js from package.json.\nexport const VERSION = ${JSON.stringify(pkg.version)};\n`);
