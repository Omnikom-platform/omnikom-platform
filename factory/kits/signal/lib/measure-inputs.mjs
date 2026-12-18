// What site-measure.json was measured from: the one site stylesheet (css) and the filled templates (markup). The build and the checker use this one module,
// so a stale measure is told the same way by both.
import fs from 'node:fs';
import path from 'node:path';
import * as CSS from './css.mjs';

export const minCss = (c) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{};,>])\s*/g, '$1').replace(/;}/g, '}').trim();

// the one site stylesheet, minified: the fonts css + design/foundations/base.css + src/v4/site.css + src/pages/pages.css, each read through `read` (filled from the pack)
export function siteCss(read, root) {
  const design = path.join(root, 'design');
  const fontsCss = read(path.join(design, 'assets/fonts/fonts.css')).split('@font-face').filter((b, i) => i === 0 || !/font-family: '(Fraunces|Instrument Sans|Manrope)'/.test(b)).join('@font-face');
  return minCss([fontsCss.replace(/url\((?!\/)([^)]+)\)/g, 'url(/assets/fonts/$1)'), read(path.join(design, 'foundations/base.css')), read(path.join(root, 'src/v4/site.css')), read(path.join(root, 'src/pages/pages.css'))].join('\n'));
}

export const measureInputs = (F, root) => ({ css: CSS.hash(siteCss(F.read, root)), markup: CSS.markupHash(F.fillFs(fs), path, root) });
