# Omnikom (omnikom.io): facts ledger

Rule (CLAUDE.md 3, DECISIONS 17): a fact is here only with its source. Every row below was read from the live site on 2026-12-03 by a plain
page fetch, or comes from the owner's words (M number), or from one dated public Maps lookup. Nothing is copied from the owner's handoff
document (the repository is public). Row ids (F-...) are what `clients/omnikom-io/board.json` names as the source of a not applicable row.

| Fact | Value (or "see file") | Source (file:line, URL + date read, or owner's words + date) | Verified on |
|---|---|---|---|
| F-NAME Business name shown | Omnikom | https://omnikom.io/ page footer and title, read 2026-12-03 | 2026-12-03 |
| F-TITLE Home page title | Managed Real Estate Production Teams & Cold Calling, then a vertical bar and Omnikom | https://omnikom.io/ , title tag, read 2026-12-03 | 2026-12-03 |
| F-DESC Home page description | dedicated real estate cold callers, ISAs, marketing specialists and transaction support, managed around your team and connected to your existing CRM | https://omnikom.io/ , meta description, read 2026-12-03 | 2026-12-03 |
| F-SERVICES Services on the home page | cold calling and seller prospecting; ISA and lead conversion; real estate marketing; transaction coordination; managed production teams | https://omnikom.io/ read 2026-12-03 (links /solutions/cold-calling, /solutions/isa-lead-conversion, /solutions/real-estate-marketing, /solutions/transaction-coordination, /production-teams) | 2026-12-03 |
| F-AUDIENCE Who the site says it helps | real estate teams, brokerages, wholesalers, investors and acquisition companies | https://omnikom.io/ read 2026-12-03 (links under /who-we-help/) | 2026-12-03 |
| F-PRICE Price shown on the home page | dedicated cold calling from $1,299 a month for one caller; managed production teams priced to the operation | https://omnikom.io/ read 2026-12-03 | 2026-12-03 |
| F-AREA Where they work | national and remote: no city, address or service area on the home page; the trust line says "across the 50 states" | https://omnikom.io/ read 2026-12-03; owner's words M390 (head-of-operations/01-owner-words.md line 2725) | 2026-12-03 |
| F-TRUST Trust line | "trusted by +100 agents across the 50 states": the owner's wording; the source of the count is the owner | head-of-operations/01-owner-words.md M390 line 2725 (owner's words 2026-12-03) | 2026-12-03 |
| F-MENU Pages in the header and footer menus | solutions, production teams, who we help, how it works, pricing, about, FAQ, get started, founder, privacy, terms, cookies | https://omnikom.io/ read 2026-12-03 | 2026-12-03 |
| F-SOCIAL Social profiles linked from the home page | none found in the page HTML | https://omnikom.io/ read 2026-12-03 | 2026-12-03 |
| F-GBP Google Business Profile | one Maps search on 2026-12-03 for "Omnikom" returned a different company, a listing in Poland; no Omnikom profile seen. This records what one search returned (US centre point, judged by name and address only; the listing's website field was not read), not that no profile exists | https://www.google.com/search?tbm=map query "Omnikom", read 2026-12-03 (the collector's Maps reader, skills/programmatic-enterprise-web-performance/collector/src/google-local.mjs) | 2026-12-03 |

## Not facts yet (to verify before any client-facing use)
- The "+100 agents" count: its source is the owner (M390); it is recorded here as given.
- People, contact details, lead routing, add-ons and the workspace: unknown until the account switch.
- A Google Business Profile may exist under a service-area listing that one Maps request did not return; F-GBP is one search, not proof either way.
- Points that only the owner's handoff document holds are not copied here (public repository); WEBSITES holds that document.
