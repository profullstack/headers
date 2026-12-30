// React server component. No hooks and no JSX, so it renders on the server in Next's App Router
// (and any React 18+ SSR) and needs no build step here. It returns real <meta> / <link> elements,
// not a wrapper, so it can sit directly inside <head>:
//
//   <head><Head site="https://example.com/" /></head>
//
// Async: the template is the CDN's @latest, fetched and cached by index.js.

import { createElement, Fragment } from 'react';
import { bundledTemplate, headTags, tagsFor } from './index.js';

const elements = (tags) =>
  createElement(Fragment, null, ...tags.map((t, i) => createElement(t.tag, { key: `pfs-head-${i}`, ...t.attrs })));

/** @param {{ site: string, version?: string, templateUrl?: string, template?: any }} props */
export async function Head(props) {
  return elements(await headTags(props));
}

/** Synchronous variant from the bundled template, for client components or old React. */
export function HeadSync(props) {
  return elements(tagsFor(bundledTemplate, props));
}

export default Head;
