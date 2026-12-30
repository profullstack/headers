// Pure rendering: which tags a site gets from a template, and the HTML for them. No network here.
//
// The template is remote data, so every tag is rebuilt from an allowlist: only <meta name|property
// content> and a few inert <link rel href> forms ever render, values come from a character set that
// needs no escaping in HTML, in a JSON string or in an nginx string, and names that change how a
// page behaves or is indexed (robots, viewport, og:*, a stylesheet link) are refused. A bad or
// compromised publish can add an inert tag; it cannot add script, style or a noindex.

/** The template format this install can draw. A template asking for more is not used. */
export const RENDERER = 1;

/** Letters, digits and punctuation that mean nothing to HTML, JSON, nginx or a shell. */
const VALUE = /^[A-Za-z0-9 _.,:;=+/@~?%#()*!|-]*$/;
const META_NAME = /^[A-Za-z][A-Za-z0-9:._-]{0,63}$/;
const HOST = /^(\*|(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+)$/;

/** meta names that steer browsers and crawlers: a site sets these itself, never the shared template. */
const META_REFUSED = new Set([
  'robots', 'googlebot', 'bingbot', 'slurp', 'referrer', 'viewport', 'description', 'keywords', 'author',
  'theme-color', 'color-scheme', 'generator', 'application-name', 'charset', 'supported-color-schemes',
  'apple-itunes-app', 'apple-mobile-web-app-capable', 'format-detection', 'darkreader-lock',
]);
const PROPERTY_REFUSED = /^(og|twitter|article|book|profile|video|music):/i;
/** link rels that load nothing and change nothing on the page. */
const LINK_RELS = new Set(['me', 'author', 'publisher', 'webmention', 'pingback']);

/** @param {unknown} v @param {number} max */
function value(v, max) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s && s.length <= max && VALUE.test(s) ? s : null;
}

/**
 * One tag from a template, rebuilt from the allowlist, or null when it may not render.
 * @param {any} t
 * @returns {{ tag: 'meta' | 'link', attrs: Record<string, string> } | null}
 */
export function sanitizeTag(t) {
  if (!t || typeof t !== 'object') return null;
  if (t.tag === 'meta') {
    const key = typeof t.name === 'string' ? 'name' : typeof t.property === 'string' ? 'property' : null;
    if (!key || (t.name != null && t.property != null)) return null;
    const name = String(t[key]).trim();
    if (!META_NAME.test(name)) return null;
    if (key === 'name' && META_REFUSED.has(name.toLowerCase())) return null;
    if (key === 'property' && PROPERTY_REFUSED.test(name)) return null;
    const content = value(t.content, 512);
    return content ? { tag: 'meta', attrs: { [key]: name, content } } : null;
  }
  if (t.tag === 'link') {
    const rel = typeof t.rel === 'string' ? t.rel.trim().toLowerCase() : '';
    const href = value(t.href, 512);
    if (!LINK_RELS.has(rel) || !href || !/^https:\/\/[a-z0-9.-]+(\/|$)/i.test(href)) return null;
    /** @type {Record<string, string>} */
    const attrs = { rel, href };
    for (const k of ['type', 'title']) {
      if (t[k] == null) continue;
      const v = value(t[k], 120);
      if (!v) return null;
      attrs[k] = v;
    }
    return { tag: 'link', attrs };
  }
  return null;
}

/**
 * The hostname a `site` option names: a URL or a bare host, lower-cased, without a port.
 * @param {string} site
 */
export function siteHost(site) {
  const raw = String(site ?? '').trim();
  if (!raw) throw new TypeError('@profullstack/headers: `site` is required (e.g. "https://example.com/")');
  return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase().replace(/\.$/, '');
}

/**
 * Does a template host pattern cover a hostname? "*" covers everything, "*.example.com" every name
 * under example.com (not example.com itself), anything else is an exact name.
 * @param {string} pattern @param {string} host
 */
export function hostMatches(pattern, host) {
  const p = String(pattern ?? '').trim().toLowerCase();
  if (!HOST.test(p)) return false;
  if (p === '*') return true;
  if (p.startsWith('*.')) return host.endsWith(p.slice(1)) && host.length > p.length - 1;
  return p === host;
}

/**
 * The tags a site gets: every set whose hosts cover it, in template order, each tag once.
 * `www.example.com` gets what `example.com` gets.
 * @param {any} template
 * @param {{ site: string }} opts
 * @returns {{ tag: 'meta' | 'link', attrs: Record<string, string> }[]}
 */
export function tagsFor(template, opts) {
  const host = siteHost(opts?.site);
  const names = host.startsWith('www.') ? [host, host.slice(4)] : [host];
  const seen = new Set();
  const out = [];
  for (const set of Array.isArray(template?.sets) ? template.sets : []) {
    if (!set || !Array.isArray(set.hosts) || !Array.isArray(set.tags)) continue;
    if (!set.hosts.some((p) => names.some((h) => hostMatches(p, h)))) continue;
    for (const raw of set.tags) {
      const tag = sanitizeTag(raw);
      if (!tag) continue;
      const html = renderTag(tag);
      if (seen.has(html)) continue;
      seen.add(html);
      out.push(tag);
    }
  }
  return out;
}

/** @param {{ tag: string, attrs: Record<string, string> }} tag */
export function renderTag(tag) {
  return `<${tag.tag}${Object.entries(tag.attrs).map(([k, v]) => ` ${k}="${v}"`).join('')}>`;
}

/**
 * The HTML for a site's tags, ready to sit inside <head>. Empty when the template has none for it.
 * @param {any} template
 * @param {{ site: string }} opts
 */
export function renderHead(template, opts) {
  return tagsFor(template, opts).map(renderTag).join('');
}

const OPEN = '<!--pfs-headers-->';
const CLOSE = '<!--/pfs-headers-->';
const BLOCK = /<!--pfs-headers-->[\s\S]*?<!--\/pfs-headers-->/g;

/**
 * Put tags into an HTML document's head, replacing what an earlier call put there. They go before
 * </head>; a page with no </head> gets them after <head>, else before <title>, else after the
 * doctype, which is still the head as far as an HTML parser is concerned.
 * @param {string} html a whole HTML document
 * @param {string} tags output of headHtml / renderHead; '' only removes an earlier block
 */
export function injectHead(html, tags) {
  const doc = String(html ?? '').replace(BLOCK, '');
  if (!tags) return doc;
  const block = OPEN + tags + CLOSE;
  const at = (re, after) => {
    const m = re.exec(doc);
    return m ? m.index + (after ? m[0].length : 0) : -1;
  };
  let i = at(/<\/head\s*>/i, false);
  if (i < 0) i = at(/<head(\s[^>]*)?>/i, true);
  if (i < 0) i = at(/<title[\s>]/i, false);
  if (i < 0) i = at(/<!doctype[^>]*>/i, true);
  if (i < 0) i = 0;
  return doc.slice(0, i) + block + doc.slice(i);
}
