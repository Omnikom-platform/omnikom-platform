// Every fields section: what it holds decides what it prints. A section with no fields (its facts were missing) prints nothing.
import { html } from '../html.mjs';

const tel = (phone) => `tel:${String(phone).replace(/[^0-9+]/g, '')}`;
const sources = (list) => (list && list.length ? html`<ul class="sources">${list.map((s) => html`<li>Source: <a href="${s.url}">${s.name}</a>, ${s.date}</li>`)}</ul>` : '');

export default function render({ section, data, ctx }) {
  if (!data || !data.heading) return html``;
  if (section.id === 'hero') return html`<section class="block hero" data-section="hero"><div class="wrap">
<h1>${data.heading}</h1>
${data.lead ? html`<p class="lead">${data.lead}</p>` : ''}
<div class="actions">${data.action ? html`<a class="button" href="#contact">${data.action}</a>` : ''}<a class="second" href="${tel(ctx.settings.phone)}">Call ${ctx.settings.phone}</a></div>
${sources(data.sources)}
</div></section>`;
  return html`<section class="block" data-section="${section.id}"><div class="wrap">
<h2>${data.heading}</h2>
${data.text ? html`<p>${data.text}</p>` : ''}
${data.figures ? html`<ul class="figures">${data.figures.map((f) => html`<li><span class="figure">${f.value}</span> <span class="muted">${f.label}</span></li>`)}</ul>` : ''}
${data.steps ? html`<ol class="steps">${data.steps.map((s) => html`<li><h3>${s.title}</h3><p>${s.text}</p></li>`)}</ol>` : ''}
${data.items ? html`<div class="answers">${data.items.map((q) => html`<div><h3>${q.question}</h3><p>${q.answer}</p></div>`)}</div>` : ''}
${sources(data.sources)}
</div></section>`;
}
