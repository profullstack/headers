import type { ReactElement } from 'react';
import type { HeadOptions } from './index.js';

export function Head(props: HeadOptions): Promise<ReactElement>;
export function HeadSync(props: { site: string }): ReactElement;
export default Head;
