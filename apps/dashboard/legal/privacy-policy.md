> **DRAFT - not legal advice.** Written by the site-legal skill on 2026-12-01 for [MISSING: business.legal_name - What is the legal name of the company that runs Omnikom (and its entity type and state)?] from the facts file
> apps/dashboard/legal/facts.json. A licensed lawyer must read and approve it before it is published. Remove this box and the "Review notes"
> section only after that approval.

# Privacy policy

**Omnikom** ([MISSING: business.legal_name - What is the legal name and entity type of the company that runs Omnikom?]) - last updated {{publish_date}}

This policy covers app.omnikom.ai, the dashboard where a business signs in to run its website and read its leads.

## The short version
- We get your email address when you sign in, what you save for your business, and the leads that visitors of your business website send through its forms.
- We use these to run your website and your lead inbox, and to keep a record of changes and of consent.
- Supabase, Cloudflare and Resend get the details they need to run, host and send for us.
- [CHECK: sells_personal_info and shares_for_cross_context_ads are not answered. Do not publish a "we do not sell or share" line until the owner confirms it in writing.]
- You can ask to see, correct or delete your details through the contact below.

## Who we are and how to reach us
Omnikom runs this dashboard.

- Company: [MISSING: business.legal_name - What is the legal name and entity type of the company that runs Omnikom?]
- Address: [MISSING: privacy_contact.mailing_address - Which postal address receives privacy requests?]
- Privacy requests by email: [MISSING: privacy_contact.email - Which email address receives privacy requests?]

## What we collect and why
- **Your sign-in details.** Your email address, and the name on your team profile if there is one. They come from you when you are invited or sign in. We use them to send your sign-in link and to show your business team. We keep them [MISSING: collects[0].kept_for - How long are a login's details kept after it leaves a business or closes?].
- **What you save for your business.** Site text and photos, settings, alert addresses and the team list. You give them to us. We use them to run your website and your lead inbox.
- **Leads.** When a visitor sends a form on a business website, we store their name, contact details and message, notes the business adds, and the wording of the consent they saw. We store them for the business. Messages are kept 1,461 days. The record of consent is kept after a lead is deleted, with no end date, so the business can show what the person agreed to [CHECK: records_kept_after_delete - the lawyer confirms the reason and the period].
- **A record of changes.** Who did what and when in the dashboard. It is kept 730 days [CHECK: the period is a proposal with no sourced rule].
- **A security record.** Refused calls, failed signatures and quota hits, with where each came from. Only our staff read it. It is kept 365 days [CHECK: facts do not say whether the source is an IP address].
- **In your browser.** Your sign-in session, unsaved editor drafts and the last site you chose are kept in your browser's local storage, not in cookies.

We do not collect sensitive details on purpose [CHECK: sensitive_data is not answered. Leads hold what a business's own forms ask for, which this page cannot list. The lawyer decides the wording.]. Please do not put a Social Security number, bank account number or health details into a form.

## Who we share it with
These companies are our service providers. Each gets the details it needs for its job.
- **Supabase** runs our database, sign-in, file storage and functions, in the US West region. It gets the details listed above.
- **Cloudflare** hosts this dashboard and its address. It gets the technical data of each visit.
- **Resend** sends sign-in links, invites and new-lead alerts. It gets the address and text of those emails.

We also give a business the leads sent to its own website.

## Selling and sharing
[CHECK: sells_personal_info and shares_for_cross_context_ads are not answered, so this page says nothing about them. The owner answers; the lawyer decides the wording.][^ca-ccpa-threshold]

## Cookies and tracking
The dashboard's own code sets no cookies. We found no analytics, advertising or session-replay script in it in our check of 2026-11-30 [CHECK: a scan of the built app in a browser has not been run].

How we respond to "Do Not Track" and to Global Privacy Control: [MISSING: honors_do_not_track - Does the dashboard do anything when a browser sends Do Not Track or Global Privacy Control?]

Other companies on this site that may collect information about you over time and across websites: none found [CHECK: caloppa - confirm with the scan above].[^ca-caloppa-content]

## Your choices and rights
You can ask us to see, correct or delete your details, or to stop contacting you. [CHECK: privacy_request_handling.offer_to_everyone - include only if the owner decides to offer these to everyone.][^ca-ccpa-rights]

- **How to ask.** Write to the contact above.[^ca-ccpa-methods]
- **How we confirm it is you.** [MISSING: privacy_request_handling.verification_method - How does Omnikom confirm a person before it shows or deletes details?][^ca-ccpa-verify]
- **How long we take.** We confirm we got your request within 10 business days and answer within 45 days. If we need more time, we tell you why, once, and take at most 45 more days.[^ca-ccpa-timeline]
- **Leads.** If your details are in a business's lead inbox, that business decides what to do with them. Tell us which business and we pass your request on [CHECK: who_handles - the owner confirms this practice].
- We send no marketing email. We email sign-in links, invites and lead alerts only.

## Children
This dashboard is for business teams. It is not for children under 13, and we do not knowingly collect details from them. If we learn we hold a child's details, we delete them [CHECK: children.action_on_discovery - the owner confirms].[^us-coppa-scope]

## How we protect it
- The dashboard is served only over an encrypted (HTTPS) connection.
- Each business sees only its own data.
- You sign in with an emailed link. The dashboard has no password.

No service can promise perfect security, so we cannot promise it either.[^us-ftc-privacy-promises]

## Changes to this policy
When we change this policy, we change the date at the top. [MISSING: privacy.material_change_notice - How should people be told of a material change, beyond the date at the top?][^ca-caloppa-content]

## Review notes (remove before publishing)
- **Facts this page relied on:** apps/dashboard/legal/facts.json: business.public_name, collects[0-5], recipients[0-2], security_measures, children.directed_to_children_under_13, trackers_on_build (each with its source in the file's sources block).
- **Decisions behind this page:** D0 no escalation shown by the facts (sensitive_data and sale or sharing are unanswered, not false). D1 undecided (revenue, consumers and sale or sharing unknown). D2 CalOPPA applies (logins from California possible; states_served unknown). D3 undecided (states_served empty). D5 rights drafted with a CHECK. D7 general-audience line.
- **Open questions for this page:** the MISSING and CHECK markers above; all are in questions.md and summary.json.
- **Sources:**

[^ca-caloppa-content]: CA-CALOPPA-CONTENT - https://www.leginfo.ca.gov/pub/13-14/bill/asm/ab_0351-0400/ab_370_bill_20130927_chaptered.htm (read 2026-11-21) - CONFIRMED for the 2013 text; UNCONFIRMED that Bus. & Prof. Code 22575 is unchanged since.
[^us-coppa-scope]: US-COPPA-SCOPE - https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-16?part=312&section=312.3 (read 2026-11-21) - CONFIRMED.
[^us-ftc-privacy-promises]: US-FTC-PRIVACY-PROMISES - https://www.ftc.gov/business-guidance/privacy-security (read 2026-11-21) - CONFIRMED (15 USC 45 itself not opened).
[^ca-ccpa-rights]: CA-CCPA-RIGHTS - https://cppa.ca.gov/regulations/pdf/ccpa_statute_eff_20260101.pdf sec. 7011(e)(2) (read 2026-11-21) - CONFIRMED. Modelled on; the business's own promise, if it applies at all (D1 undecided).
[^ca-ccpa-methods]: CA-CCPA-METHODS - https://cppa.ca.gov/regulations/pdf/ccpa_statute_eff_20260101.pdf sec. 7020(a)-(b) (read 2026-11-21) - CONFIRMED. Modelled on.
[^ca-ccpa-verify]: CA-CCPA-VERIFY - https://cppa.ca.gov/regulations/pdf/ccpa_statute_eff_20260101.pdf sec. 7060(a)-(b) (read 2026-11-21) - CONFIRMED for 7060; 7061-7062 not read (UNCONFIRMED). Modelled on.
[^ca-ccpa-timeline]: CA-CCPA-TIMELINE - https://cppa.ca.gov/regulations/pdf/ccpa_statute_eff_20260101.pdf sec. 7021(a)-(b) (read 2026-11-21) - CONFIRMED. Modelled on.
[^ca-ccpa-threshold]: CA-CCPA-THRESHOLD - https://cppa.ca.gov/pdf/20260101_ccpa_statute.pdf Civ. Code 1798.140(d)(1)(A)-(C); https://cppa.ca.gov/regulations/cpi_adjustment.html (read 2026-11-21) - CONFIRMED. Cited only to say why the lawyer is asked (D1 undecided).
