# @profullstack/headers

One set of `<head>` tags for every Profullstack site. A site-ownership token (the
`<meta name="something-verify" content="...">` a service reads from your home page) is added
here once and reaches every site, instead of being pasted into each one.

**Publish once, every site updates.** The tags ship as data (`template.json`). At render time each
site fetches `https://cdn.jsdelivr.net/npm/@profullstack/headers@latest/template.json` (15 min
cache, 1.5 s timeout, the bundled copy as the fallback), so a release reaches every site with no
bump, rebuild or redeploy. Install it as `"@profullstack/headers": "latest"` too, so the render
code follows on the next install.

It renders on the server: a verifier reads your HTML and never runs script.

## Add a tag

Edit `src/template.js`, bump the version, `npm run build`, publish.

```js
{
  id: 'example',
  note: 'example.com site verification',
  tags: [{ tag: 'meta', name: 'example-verify', content: 'TOKEN' }],
  hosts: ['profullstack.com', '*.pit.world'],   // exact, "*.name" (below it, not the name itself), or "*"
}
```

A site gets the tags of every set whose `hosts` cover it; `www.example.com` gets what
`example.com` gets.

## Install

```sh
pnpm add @profullstack/headers@latest   # or npm i / bun add
```

## Next.js (App Router)

```jsx
// app/layout.jsx (a server component)
import { Head } from '@profullstack/headers/react';

<html>
  <head>
    <Head site="https://example.com/" />
  </head>
  <body>{children}</body>
</html>
```

or through the metadata API:

```js
import { headMeta } from '@profullstack/headers';
export async function generateMetadata() {
  return { other: await headMeta({ site: 'https://example.com/' }) };
}
```

## Hono / Express / Bun / SvelteKit

```js
import { headHtml, withHead, withHeadHtml } from '@profullstack/headers';

const tags = await headHtml({ site: 'https://example.com/' });     // put it inside <head>
const page = await withHeadHtml(html, { site: 'https://example.com/' }); // or hand it the whole page
app.use(async (c, next) => { await next(); c.res = await withHead(c.res, { site: 'https://example.com/' }); });
```

`withHead` only touches an uncompressed `text/html` response, and returns the same response when
the site has no tags.

## Static HTML (no server)

```sh
npx @profullstack/headers inject --site https://example.com/ public/index.html
```

writes the tags before `</head>` between `<!--pfs-headers-->` markers; running it again replaces
that block. `html` prints the tags, `tags` prints them as JSON, `hosts` lists every host the
template names.

## At a reverse proxy

A box that fronts many sites can add the tags without any app change: read `template.json`, and
for each host put its tags before `</head>` of the home page (nginx `sub_filter`). Profullstack's
dev2 edge does this for every site it serves, from the same template
(`cli-tools/dev2`, `head-inject.json`).

## Options

| option | default | |
|---|---|---|
| `site` | required | your homepage or hostname; decides which sets apply |
| `version` | `latest` | `'0.1.0'` pins a release (immutable on jsDelivr), `'bundled'` never fetches |
| `templateUrl` | | a full template URL; wins over `version` |
| `template` | | render this object instead of fetching |

For a whole deployment without code changes: `PROFULLSTACK_HEADERS_VERSION=0.1.0` (or `bundled`),
`PROFULLSTACK_HEADERS_TEMPLATE_URL=...`, `PROFULLSTACK_HEADERS_OFFLINE=1`.

## What a template can and cannot do

The template is remote data, so it is not trusted. Every tag is rebuilt from an allowlist:

- `<meta name|property content>` and `<link rel href>` with `rel` one of `me`, `author`,
  `publisher`, `webmention`, `pingback` and an `https://` href. Nothing else renders: no script,
  no style, no `http-equiv`.
- Names that change how a page behaves or is indexed are refused: `robots`, `googlebot`,
  `referrer`, `viewport`, `description`, `theme-color`, `og:*`, `twitter:*` and the like. A site
  sets those itself.
- Values are letters, digits, spaces and `_ . , : ; = + / @ ~ ? % # ( ) * ! | -`. A value with a
  quote, `<`, `>`, `&`, `$` or a backslash drops its tag, so the same string is safe in HTML, in
  JSON and in an nginx config.

So a bad or compromised publish can add an inert tag to the sites that follow `@latest`; it cannot
run code on them or take them out of a search index. A site that wants no moving parts pins a
version.

## License

MIT
