// The lead form: posts to the site's own lead endpoint with the consent wording shown. The box is optional and never pre-ticked: consentOptional
// tells the endpoint to send an unticked form on with "No consent to call or text" (owner's order, 2026-12-15).
import { html } from '../html.mjs';
import { renderField } from '../fields.mjs';

export default function render({ section, form, choices = {}, ctx }) {
  const consent = form.consent ? ctx.notices[form.consent.notice] : null;
  return html`<section class="block" id="contact" data-section="${section.id}"><div class="wrap">
<h2>${section.heading || form.label}</h2>
<form method="post" action="/api/lead">
<input type="hidden" name="form" value="${section.form}">
<input type="hidden" name="page" value="${ctx.page.path}">
${Object.entries(form.fields).map(([key, f]) => html`${renderField(key, f, { refOptions: choices[key] || [] })}
`)}
<div class="hp" aria-hidden="true"><label>Leave this empty <input type="text" name="hp" tabindex="-1" autocomplete="off"></label></div>
${consent ? html`<p class="consent"><label><input type="checkbox" name="consent" value="yes"> <span>${consent.title} (optional)<br>${consent.text}</span></label></p>
<input type="hidden" name="consentOptional" value="yes">
<input type="hidden" name="consentText" value="${consent.text}">` : ''}
<p><button class="button" type="submit">${section.button || 'Send'}</button></p>
</form>
</div></section>`;
}
