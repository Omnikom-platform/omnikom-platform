// The page shell scaffold-design.mjs copies: head, header with the phone, footer with the business block and the powered-by line.
import { html, raw, jsonScript } from '../html.mjs';

const tel = (phone) => `tel:${String(phone).replace(/[^0-9+]/g, '')}`;

export default function render({ page, main, ctx }) {
  const { origin, settings, nav, assets, media } = ctx;
  const url = origin + page.path;
  const home = nav.some((n) => n.path === '/') ? '/' : (nav[0] ? nav[0].path : '/');
  const logo = settings.logo ? media(settings.logo.asset) : null;
  const a = settings.address || {};
  const org = { '@type': 'Organization', '@id': `${origin}/#organization`, name: settings.businessName, url: `${origin}/`, telephone: settings.phone, email: settings.email };
  if (logo) org.logo = origin + logo.url;
  const graph = [
    org,
    { '@type': 'WebSite', '@id': `${origin}/#website`, url: `${origin}/`, name: settings.businessName, publisher: { '@id': `${origin}/#organization` } },
    { '@type': 'WebPage', '@id': `${url}#webpage`, url, name: page.seo.title || page.title, description: page.description, isPartOf: { '@id': `${origin}/#website` }, about: { '@id': `${origin}/#organization` } },
  ];
  const title = page.seo.title || page.title;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${page.description}">
${page.noindex ? raw('<meta name="robots" content="noindex, follow">') : ''}
${page.kind === '404' ? '' : html`<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="en" href="${url}">
<meta property="og:url" content="${url}">`}
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${page.description}">
${logo ? html`<link rel="icon" href="${logo.url}">` : ''}
${assets.style}
<script type="application/ld+json">
${jsonScript({ '@context': 'https://schema.org', '@graph': graph })}
</script>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="site-header"><div class="wrap">
<a class="brand" href="${home}">${logo ? html`<img src="${logo.url}" alt="" width="${logo.width}" height="${logo.height}">` : ''}<span>${settings.businessName}</span></a>
<a class="header-call" href="${tel(settings.phone)}">${settings.phone}</a>
</div></header>
<main id="main">
${main}
</main>
<footer class="site-footer"><div class="wrap">
<p>${settings.businessName}</p>
${settings.address ? html`<address>${[a.street, a.city, [a.region, a.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</address>` : ''}
<p><a href="${tel(settings.phone)}">${settings.phone}</a></p>
<p><a href="mailto:${settings.email}">${settings.email}</a></p>
${(settings.licences || []).map((l) => html`<p>Licence: ${l.authority} ${l.number}</p>`)}
<p>Powered by <a href="https://omnikom.io">Omnikom</a></p>
</div></footer>
${assets.js.map((h) => html`<script src="${h}" defer></script>`)}
</body>
</html>
`;
}
