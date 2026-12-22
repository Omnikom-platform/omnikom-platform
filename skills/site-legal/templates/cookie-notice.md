<!-- Template: the cookie and tracking notice, and the banner text if one is needed. The list of trackers comes ONLY
from trackers_on_build[] (the build's own scan with its date). Never list a tool "most sites use". If the list is empty or
has no source, the page says [MISSING: trackers_on_build - run the build's tracker scan]. -->

> **DRAFT - not legal advice.** Written by the site-legal skill on {{today}} for {{business.legal_name}} from the facts
> file {{facts_path}}. A licensed lawyer must read and approve it before it is published. Remove this box and the
> "Review notes" section only after that approval.

# Cookies and tracking

**{{business.public_name}}** - last updated {{publish_date}}

## The short version
One or two sentences: what the site uses, and whether any of it is for advertising.

## What runs on this website
A table from `trackers_on_build[]`: name, what it does, sets cookies (yes/no), needed for the site to work (yes/no),
who runs it.

(if the site's forms send through the Omnikom lead form) One more row, not a cookie, not needed for the site to work, in these words:
"The browser tab's own memory (session storage) keeps the first page of your visit and the kind of source that brought you. It is
gone when the tab closes and leaves the browser only with a form you send. It is not kept if you choose "Necessary only" on the
cookie banner: what was kept so far is removed from your browser, and a form you send after that says only that you refused. Until
you choose, it is kept."

## Your choices
- Browser settings (block or delete cookies).
- (if any tracker is not strictly necessary and a law needs consent or opt-out) the banner or the "Cookie settings" link.
- (if shares_for_cross_context_ads or undecided) the "Do Not Sell or Share My Personal Information" link [^ca-ccpa-optout-link].
- Global Privacy Control: only what `honors_global_privacy_control` says [^ca-ccpa-gpc].
- Do Not Track: what the site does with it (CalOPPA asks the policy to say) [^ca-caloppa-content].

## Banner text (only if needed)
Decide from references/decide.md "cookie banner". If every tracker is strictly necessary or cookieless, write: "No banner
is needed for the trackers listed; add one if a tracker that sets non-essential cookies is added." Otherwise give:
- the banner line (one sentence, what and why, link to this page),
- the two buttons with equal weight ("Accept", "Reject") or, for an opt-out model, "Do Not Sell or Share" and "OK",
- the settings panel labels.

## Review notes (remove before publishing)
- **Facts this page relied on:** the scan date and source of trackers_on_build.
- **Open questions for this page:** ...
- **Sources:** footnotes.
