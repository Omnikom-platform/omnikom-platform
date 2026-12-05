import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

type G = { document?: { title: string }; __effects?: Array<() => void> };
const g = globalThis as unknown as G;
/** The tab title a screen sets. A test file mocks react's useEffect with the line below (it pushes to globalThis.__effects: a static render runs no effect), then this renders the screen once, runs the effects by hand and reads document.title. */
export function titleOf<P extends object>(screen: ComponentType<P>, props: P): string {
  g.document = { title: '' };
  g.__effects = [];
  renderToStaticMarkup(createElement(screen, props));
  g.__effects.forEach(f => f());
  return g.document.title;
}
