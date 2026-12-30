// @profullstack/headers: one set of <head> tags for every Profullstack site.
//
// The tags live in template.js and ship as template.json. `headHtml` fetches the @latest template
// (or a pinned `version`) from the CDN at render time (cached, with the bundled copy as the
// fallback), so publishing a release is the whole rollout: no site has to bump, rebuild or redeploy.
import template from './template.js';
import { VERSION } from './version.js';
import { RENDERER, injectHead, renderHead, tagsFor } from './render.js';

export { RENDERER, hostMatches, injectHead, renderHead, renderTag, sanitizeTag, siteHost, tagsFor } from './render.js';
export { VERSION };

/** The template shipped in this install. */
export const bundledTemplate = { ...template, version: VERSION };
const bundled = bundledTemplate;

export const TEMPLATE_URL = 'https://cdn.jsdelivr.net/npm/@profullstack/headers@latest/template.json';

/**
 * The CDN template URL for a version. `latest` (the default) follows every release; an exact
 * version such as '0.1.0' is immutable on jsDelivr, so a later publish cannot reach the site.
 * @param {string} [version]
 */
export function templateUrl(version = 'latest') {
  const v = String(version).trim();
  if (!/^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/.test(v)) throw new TypeError(`@profullstack/headers: bad template version ${JSON.stringify(version)}`);
  return `https://cdn.jsdelivr.net/npm/@profullstack/headers@${v}/template.json`;
}

// 15 min: a page cache (ISR) and Next's fetch cache both sit in front of this one and each serves
// one stale copy before refreshing, so the layers add up.
const DEFAULT_TTL_MS = 15 * 60 * 1000;
const NEXT_REVALIDATE_S = 300;
const FAILURE_TTL_MS = 5 * 60 * 1000;

/** One cache entry per template URL, so a pinned version and @latest never share one. */
/** @type {Map<string, { template: any, until: number, pending: Promise<any> | null }>} */
const caches = new Map();

/** @param {string} url */
function cacheFor(url) {
  let c = caches.get(url);
  if (!c) caches.set(url, (c = { template: null, until: 0, pending: null }));
  return c;
}

/** The URL a call fetches: url, then version, then the env overrides, then @latest. */
function resolveUrl(opts, env) {
  if (opts.url) return opts.url;
  if (opts.version) return templateUrl(opts.version);
  if (env.PROFULLSTACK_HEADERS_TEMPLATE_URL) return env.PROFULLSTACK_HEADERS_TEMPLATE_URL;
  if (env.PROFULLSTACK_HEADERS_VERSION) return templateUrl(env.PROFULLSTACK_HEADERS_VERSION);
  return TEMPLATE_URL;
}

/** @param {any} opts @param {Record<string, string | undefined>} env */
function wantsBundled(opts, env) {
  const v = opts.version ?? (opts.url ? undefined : env.PROFULLSTACK_HEADERS_VERSION);
  return env.PROFULLSTACK_HEADERS_OFFLINE === '1' || v === 'bundled';
}

/** @param {any} t */
function usable(t) {
  return t && typeof t === 'object' && Array.isArray(t.sets) && Number(t.renderer ?? 1) <= RENDERER;
}

/** Compare stable numeric package versions; null for anything else. */
function compareVersions(a, b) {
  const parse = (v) => {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v ?? ''));
    return m ? m.slice(1).map(Number) : null;
  };
  const left = parse(a);
  const right = parse(b);
  if (!left || !right) return null;
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}

/** Keep the moving alias from going back behind this install or a newer template already seen. */
function latestCandidate(candidate, cache) {
  let current = bundled;
  if (cache.template && compareVersions(cache.template.version, current.version) > 0) current = cache.template;
  return compareVersions(candidate.version, current.version) < 0 ? current : candidate;
}

/** Next.js patches fetch (and marks it) and sets NEXT_RUNTIME in its servers. */
function underNext() {
  // @ts-ignore Next's marker on its patched fetch
  if (globalThis.fetch && globalThis.fetch.__nextPatched) return true;
  // Written out literally so Next's compile-time define can replace it.
  return typeof process !== 'undefined' && !!process.env.NEXT_RUNTIME;
}

async function fetchTemplate(doFetch, url, timeoutMs) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs ?? 1500) : null;
  /** @type {RequestInit & { next?: { revalidate: number } }} */
  const init = { signal: ctrl?.signal, headers: { accept: 'application/json' }, next: { revalidate: NEXT_REVALIDATE_S } };
  const res = await doFetch(url, init).finally(() => timer && clearTimeout(timer));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const t = await res.json();
  if (!usable(t)) throw new Error('template not usable by this renderer');
  return t;
}

/**
 * The newest template this install can render. Never throws and never waits longer than
 * `timeoutMs`: a slow or broken CDN gives the bundled template.
 *
 * `version` pins the CDN template ('0.1.0'); 'bundled' never fetches. Also settable for a whole
 * deployment with the PROFULLSTACK_HEADERS_VERSION env var. Default: @latest.
 *
 * @param {{ url?: string, version?: string, ttlMs?: number, timeoutMs?: number, fetch?: typeof fetch, now?: () => number }} [opts]
 */
export async function latestTemplate(opts = {}) {
  const env = typeof process !== 'undefined' ? process.env ?? {} : {};
  if (wantsBundled(opts, env)) return bundled;
  let url;
  try {
    url = resolveUrl(opts, env);
  } catch {
    return bundled;
  }
  const cache = cacheFor(url);
  const clock = opts.now ?? Date.now;
  const keep = (t) => (url === TEMPLATE_URL ? latestCandidate(t, cache) : t);
  // Under Next.js, always go through fetch: Next caches it (revalidate 300 s) AND marks the route
  // as revalidating. Answering from memory instead would leave a page rendered at build time fully
  // static, so it would never see a template release.
  if (!opts.fetch && underNext()) {
    try {
      cache.template = keep(await fetchTemplate(globalThis.fetch, url, opts.timeoutMs));
      cache.until = clock() + (opts.ttlMs ?? DEFAULT_TTL_MS);
      return cache.template;
    } catch {
      return cache.template ?? bundled;
    }
  }
  if (cache.template && clock() < cache.until) return cache.template;
  // Stale while revalidating: hand back what we have, refresh once.
  if (cache.template && cache.pending) return cache.template;
  const doFetch = opts.fetch ?? globalThis.fetch;
  if (typeof doFetch !== 'function') return bundled;
  cache.pending = (async () => {
    try {
      cache.template = keep(await fetchTemplate(doFetch, url, opts.timeoutMs));
      cache.until = clock() + (opts.ttlMs ?? DEFAULT_TTL_MS);
    } catch {
      cache.template = cache.template ?? bundled;
      cache.until = clock() + FAILURE_TTL_MS;
    } finally {
      cache.pending = null;
    }
    return cache.template;
  })();
  return cache.template ?? cache.pending;
}

/** Forget the cached template (tests, or a manual refresh hook). */
export function resetTemplateCache() {
  caches.clear();
}

/** @param {any} opts */
async function templateFor(opts) {
  return opts.template ?? (await latestTemplate({ version: opts.version, url: opts.templateUrl }));
}

/**
 * The tags for a site as HTML, from the @latest template (or `version`). Put it inside <head>.
 * '' when the template has nothing for this host. Use this on the server.
 * @param {{ site: string, template?: any, version?: string, templateUrl?: string }} opts
 */
export async function headHtml(opts) {
  return renderHead(await templateFor(opts), opts);
}

/** The same from the template bundled in this install, with no network. @param {{ site: string }} opts */
export function headHtmlSync(opts) {
  return renderHead(bundled, opts);
}

/**
 * The tags as data: `[{ tag: 'meta', attrs: { name, content } }, ...]`, for a framework that
 * builds its own elements.
 * @param {{ site: string, template?: any, version?: string, templateUrl?: string }} opts
 */
export async function headTags(opts) {
  return tagsFor(await templateFor(opts), opts);
}

/**
 * The `<meta name>` tags as `{ name: content }`, the shape Next's `metadata.other` takes:
 *   export async function generateMetadata() { return { other: await headMeta({ site }) }; }
 * @param {{ site: string, template?: any, version?: string, templateUrl?: string }} opts
 * @returns {Promise<Record<string, string>>}
 */
export async function headMeta(opts) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const t of await headTags(opts)) if (t.tag === 'meta' && t.attrs.name) out[t.attrs.name] = t.attrs.content;
  return out;
}

/**
 * A whole HTML document with the site's tags in its head (see injectHead). For servers that build
 * pages as strings: `c.html(await withHeadHtml(page, { site }))`.
 * @param {string} html
 * @param {{ site: string, template?: any, version?: string, templateUrl?: string }} opts
 */
export async function withHeadHtml(html, opts) {
  return injectHead(html, await headHtml(opts));
}

/**
 * The same for a fetch Response (Hono, Bun.serve, Workers): an HTML response comes back with the
 * tags in its head, anything else is returned untouched.
 * @param {Response} res
 * @param {{ site: string, template?: any, version?: string, templateUrl?: string }} opts
 */
export async function withHead(res, opts) {
  const type = res.headers.get('content-type') ?? '';
  if (!/^text\/html\b/i.test(type) || res.headers.get('content-encoding')) return res;
  const tags = await headHtml(opts);
  if (!tags) return res;
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  headers.delete('etag');
  return new Response(injectHead(await res.text(), tags), { status: res.status, statusText: res.statusText, headers });
}
