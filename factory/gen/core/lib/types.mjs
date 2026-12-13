// The 19 page types and the default section list of each (used when the plan gives a page no sections). A type is only
// that list and the body class page-TYPE; the templates are per section kind (SEAMS section 7).
import { stop } from './stop.mjs';

const DEFAULTS = {
  home: [{ kind: 'hero' }, { kind: 'services' }, { kind: 'areas' }, { kind: 'reviews' }, { kind: 'faq' }, { kind: 'cta' }],
  about: [{ kind: 'hero' }, { kind: 'prose' }, { kind: 'team' }, { kind: 'cta' }],
  service: [{ kind: 'hero' }, { kind: 'prose' }, { kind: 'areas' }, { kind: 'form' }],
  'service-area': [{ kind: 'hero' }, { kind: 'prose' }, { kind: 'faq' }, { kind: 'form' }],
  area: [{ kind: 'hero' }, { kind: 'prose' }, { kind: 'cta' }],
  'areas-hub': [{ kind: 'hero' }, { kind: 'areas' }],
  guide: [{ kind: 'hero' }, { kind: 'prose' }, { kind: 'cta' }],
  'posts-hub': [{ kind: 'hero' }, { kind: 'posts' }],
  post: [{ kind: 'hero' }, { kind: 'prose' }, { kind: 'cta' }],
  'items-hub': [{ kind: 'hero' }, { kind: 'items' }],
  item: [{ kind: 'hero' }, { kind: 'prose' }, { kind: 'cta' }],
  team: [{ kind: 'hero' }, { kind: 'team' }],
  profile: [{ kind: 'hero' }, { kind: 'prose' }, { kind: 'cta' }],
  tool: [{ kind: 'hero' }, { kind: 'form' }],
  reviews: [{ kind: 'hero' }, { kind: 'reviews' }, { kind: 'cta' }],
  faq: [{ kind: 'hero' }, { kind: 'faq' }, { kind: 'cta' }],
  contact: [{ kind: 'hero' }, { kind: 'form' }],
  legal: [{ kind: 'hero' }, { kind: 'prose' }],
  notfound: [{ kind: 'hero' }, { kind: 'cta', heading: 'Back to the start', text: 'The page you asked for is not here.', cta: { label: 'Home', href: '/' } }],
};

export const TYPES = Object.keys(DEFAULTS);
export const KINDS = ['hero', 'prose', 'services', 'steps', 'cards', 'stats', 'areas', 'faq', 'reviews', 'posts', 'items', 'team', 'form', 'calculator', 'cta'];

export function defaultSections(type) {
  if (!Object.prototype.hasOwnProperty.call(DEFAULTS, type)) throw stop('G-TYPE', 'unknown page type "' + type + '"');
  return JSON.parse(JSON.stringify(DEFAULTS[type]));
}
