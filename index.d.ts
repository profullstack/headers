export interface HeadTag {
  tag: 'meta' | 'link';
  attrs: Record<string, string>;
}

export interface HeadSet {
  id?: string;
  note?: string;
  /** Exact hosts, "*.example.com", or "*". */
  hosts: string[];
  tags: Array<
    | { tag: 'meta'; name: string; content: string }
    | { tag: 'meta'; property: string; content: string }
    | { tag: 'link'; rel: string; href: string; type?: string; title?: string }
  >;
}

export interface HeadTemplate {
  version?: string;
  renderer?: number;
  sets: HeadSet[];
}

export interface HeadOptions {
  /** The site's homepage or hostname, e.g. "https://example.com/". */
  site: string;
  /** Render this template instead of fetching one. */
  template?: HeadTemplate;
  /** "latest" (default), an exact version such as "0.1.0", or "bundled" to never fetch. */
  version?: string;
  /** A full template URL; wins over `version`. */
  templateUrl?: string;
}

export const RENDERER: number;
export const VERSION: string;
export const TEMPLATE_URL: string;
export const bundledTemplate: HeadTemplate;

export function templateUrl(version?: string): string;
export function latestTemplate(opts?: {
  url?: string;
  version?: string;
  ttlMs?: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
}): Promise<HeadTemplate>;
export function resetTemplateCache(): void;

/** The site's tags as HTML for inside <head>; "" when there are none. */
export function headHtml(opts: HeadOptions): Promise<string>;
/** The same from the bundled template, with no network. */
export function headHtmlSync(opts: { site: string }): string;
export function headTags(opts: HeadOptions): Promise<HeadTag[]>;
/** `{ name: content }` for Next's `metadata.other`. */
export function headMeta(opts: HeadOptions): Promise<Record<string, string>>;
/** A whole HTML document with the tags in its head. */
export function withHeadHtml(html: string, opts: HeadOptions): Promise<string>;
/** An HTML Response with the tags in its head; other responses come back untouched. */
export function withHead(res: Response, opts: HeadOptions): Promise<Response>;

export function injectHead(html: string, tags: string): string;
export function renderHead(template: HeadTemplate, opts: { site: string }): string;
export function renderTag(tag: HeadTag): string;
export function tagsFor(template: HeadTemplate, opts: { site: string }): HeadTag[];
export function sanitizeTag(tag: unknown): HeadTag | null;
export function siteHost(site: string): string;
export function hostMatches(pattern: string, host: string): boolean;
