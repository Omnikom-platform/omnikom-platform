// client-copy-design.mjs: the approved design of the client copy, built in memory from the data of client-copy-data.mjs.
// Jobs R2a to R3b build the frame (head, footer, style), page 1 (the cover) and pages 2 to 8 (summary, SEO, AI search, Maps, rivals, the plan,
// how Omnikom works); the two anchor comments below (PAGES, ALL) stay. Pages 7 and 8 take their words from plan.json and how-we-work.json. Every drawn value goes through P/PC/sum and gets ONE sheet row (8 columns);
// a sentence that states a finding is printed only when the finding holds, else the build STOPs with one line naming page, sentence
// and condition. No client word is typed here: names, products and cities come from the data and the client file.
// Nothing is written here: the caller writes the html and the sheet. client-copy.mjs calls it and writes the files.
import { stop } from "./client-copy-data.mjs";
import { LATER_LABEL } from "./lib-next-step.mjs";
import { tagOf as ruleTag, starsHold } from "./client-copy-rules.mjs";

const steps = [];
for (let w = 800; w >= 320; w -= 20) steps.push(`@media screen and (max-width:${w}px){section{zoom:${(w / 816).toFixed(4)}}}`);
export const CSS = `
:root{--paper:#F4F2EC;--ink:#15161B;--ink-2:#4A4C52;--ink-3:#7D7F85;--lime:#A8D41A;--hair:rgba(21,22,27,.14);}
@page{size:Letter;margin:0}
*{box-sizing:border-box}
html,body{margin:0;background:#DAD8D0;color:var(--ink);font:400 10pt/1.5 "Open Sans",Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;-webkit-text-size-adjust:none;text-size-adjust:none}
section{position:relative;width:8.5in;height:10.99in;overflow:hidden;background:var(--paper);padding:.72in .7in .58in;margin:0 auto 16px;break-after:page;page-break-after:always}
section:last-child{break-after:auto;page-break-after:auto;margin-bottom:0}
section.cover{background:#fff;padding:0;color:#111214}
${steps.join("\n")}
@media screen{body{padding:16px 0}section{box-shadow:0 1px 8px rgba(0,0,0,.18)}}
@media print{html,body{background:var(--paper)}section{margin:0;box-shadow:none}section.cover{background:#fff;box-shadow:0 .02in 0 #fff}}
.rh{position:absolute;left:.7in;right:.7in;top:.3in;display:flex;justify-content:space-between;font:400 8pt/1 "Open Sans",sans-serif;color:var(--ink-3)}
.rh .nm{font-weight:600;color:var(--ink)}
.rf{position:absolute;left:.7in;right:.7in;bottom:.28in;display:flex;justify-content:space-between;font:400 8pt/1 "Open Sans",sans-serif;color:var(--ink-3)}
.rf b{font-weight:600;color:var(--ink)}
.cover .logo{position:absolute;left:.7in;top:.7in;height:.32in;filter:invert(1) grayscale(1) brightness(0)}
.cover .title{position:absolute;left:.7in;right:.7in;top:1.55in}
.cover .caps,.panel .caps{font:500 8.5pt/1 Montserrat,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#8A8C92;margin:0 0 14pt}
.cover h1{font:300 34pt/1.1 Montserrat,sans-serif;letter-spacing:-.02em;margin:0;max-width:11em}
.cover h1+p{font:300 17pt/1.3 Montserrat,sans-serif;margin:14pt 0 0;color:#4A4C52}
.cover .panel{position:absolute;left:.7in;width:7.1in;top:4.6in;height:2.3in;background:#111214;color:#fff;padding:.32in .38in;display:flex;flex-direction:column;justify-content:flex-end}
.cover .panel .caps{color:#9A9BA1;margin:0 0 9pt}
.cover .panel .lead{font:400 18pt/1.35 Montserrat,sans-serif;margin:0;max-width:17em}
.cover .nums{position:absolute;left:.7in;right:.7in;top:7.85in;display:grid;grid-template-columns:repeat(3,1fr);gap:0 20pt;border-top:1px solid #111214}
.cover .num{padding-top:12pt}
.cover .num b{display:block;font:300 27pt/1 Montserrat,sans-serif;color:#111214;letter-spacing:-.02em}
.cover .num span{display:block;margin-top:6pt;font:300 9pt/1.45 Montserrat,sans-serif;color:#4A4C52}
.cover .scopeline{position:absolute;left:.7in;right:.7in;top:9.75in;margin:0;font:300 9pt/1.4 Montserrat,sans-serif;color:#4A4C52}
.cover .meta{position:absolute;left:.7in;right:.7in;bottom:.5in;display:flex;justify-content:space-between;font:500 8pt/1 Montserrat,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#8A8C92}
.shead{border-top:1.4pt solid var(--ink);padding-top:9pt}
.label{font:600 7.8pt/1.3 "Open Sans",sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3)}
h2{font:400 18pt/1.2 Montserrat,Arial,sans-serif;letter-spacing:-.01em;margin:6pt 0 8pt;max-width:26em}
h3{font:500 11pt/1.25 Montserrat,Arial,sans-serif;margin:12pt 0 5pt}
h3.m0{margin-top:0}
.lede{color:var(--ink-2);font-size:10pt;max-width:44em;margin:0 0 6pt}
.two{display:grid;grid-template-columns:1fr 1fr;gap:0 26pt}
.cols2{align-items:start}
.mt{margin-top:12pt}
.note{color:var(--ink-2);font-size:8.8pt;margin:6pt 0 0}
table{width:100%;border-collapse:collapse;font-size:9pt}
th{text-align:left;font:600 7.4pt/1.3 "Open Sans",sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3);padding:0 8pt 5pt 0;border-bottom:1.2pt solid var(--ink)}
td{padding:4.5pt 8pt 4.5pt 0;border-bottom:1px solid var(--hair);vertical-align:middle}
td.r,th.r{text-align:right;padding-right:0;font-variant-numeric:tabular-nums}
td small{display:block;color:var(--ink-3);font-size:7.6pt;line-height:1.3}
.you td{font-weight:600;background:rgba(21,22,27,.05)}
.state{white-space:nowrap;font-weight:600}
.bc{width:34%;padding-right:10pt}
.bar{display:block;height:7pt;background:transparent;position:relative}
.bar i{display:block;height:100%;background:var(--ink-3)}
.bar.me i{background:var(--lime)}
.bars td{padding:3pt 8pt 3pt 0}
.bars td.r{padding-right:0}
.bars .bc{width:30%}
table.dem td:first-child{width:30%}
ul.have{list-style:none;margin:0;padding:0}
ul.have li{display:block;padding:6pt 0;border-bottom:1px solid var(--hair)}
ul.have b{display:block;font:300 18pt/1.1 Montserrat,sans-serif;letter-spacing:-.02em}
ul.have span{display:block;margin-top:2pt;font-size:9pt;color:var(--ink-2);line-height:1.4}
ol.back{list-style:none;margin:0;padding:0;counter-reset:b}
ol.back li{counter-increment:b;display:grid;grid-template-columns:.34in 1fr;padding:7pt 0;border-bottom:1px solid var(--hair);font-size:9.6pt}
ol.back li::before{content:counter(b);font:300 19pt/1 Montserrat,sans-serif;color:var(--ink-3)}
ol.back em{font-style:normal;color:var(--ink-3);font-size:8.4pt;white-space:nowrap}
.serps{display:grid;grid-template-columns:1fr 1fr;gap:0 18pt;margin-top:8pt}
.serp-h{font:600 7.6pt/1.3 "Open Sans",sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3);border-bottom:1.2pt solid var(--ink);padding-bottom:4pt}
.serp ol{list-style:none;margin:0;padding:0}
.serp li{display:grid;grid-template-columns:.3in 1fr;align-items:center;padding:3pt 0;border-bottom:1px solid var(--hair)}
.serp .pos{font:300 15pt/1 Montserrat,sans-serif;color:var(--ink-3)}
.serp .rt{min-width:0}
.serp .rt b{display:block;font-weight:400;font-size:8.6pt;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.serp small{display:block;font-size:7.4pt;color:var(--ink-3);line-height:1.3}
.serp u{text-decoration:none;font-weight:600;color:var(--ink);border:1px solid var(--ink-3);border-radius:2pt;padding:0 3pt;margin-left:3pt;font-size:6.8pt}
.serp li.me{background:rgba(21,22,27,.05);border-left:4px solid var(--lime);padding-left:6pt;margin-top:0}
.serp li.me b{font-weight:600}
.first{margin:11pt 0 0;padding:10pt 0 8pt;border-top:1px solid var(--ink);border-bottom:1px solid var(--hair)}
.big1{font:400 13pt/1.3 Montserrat,sans-serif;margin:0 0 4pt;max-width:30em}
.sm1{margin:0;font-size:9pt;color:var(--ink-2)}
.lede+.sm1{margin-top:-2pt}
.addr3{display:grid;grid-template-columns:repeat(3,1fr);gap:0 14pt;border-top:1.2pt solid var(--ink)}
.addr3>div{padding:5pt 0;border-bottom:1px solid var(--hair);font-size:9pt}
.addr3 .al{display:block;font:600 7.4pt/1.3 "Open Sans",sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3)}
.addr3 b{display:block;font-weight:400}
.fixes{margin:4pt 0 0;padding:0;list-style:none;counter-reset:f}
.fixes li{counter-increment:f;display:grid;grid-template-columns:.4in 1fr;padding:4.5pt 0;border-bottom:1px solid var(--hair)}
.fixes li::before{content:counter(f);font:300 19pt/1 Montserrat,sans-serif;color:var(--ink-3)}
.fixes li:first-child{border-left:4px solid var(--lime);padding-left:10pt;grid-template-columns:.32in 1fr}
.fixes b{font-weight:600;font-size:9.4pt}
.fixes span{display:block;color:var(--ink-2);font-size:9pt}
table.grid td{padding:4pt 8pt 4pt 0;font-size:8.2pt;vertical-align:top}
table.grid td.qq{width:34%;font-size:8.4pt}
table.grid td.qq u{text-decoration:none;color:var(--ink-3);font-size:7.2pt;display:block}
.dot{display:inline-block;width:8pt;height:8pt;border-radius:50%;border:1.3pt solid var(--ink);vertical-align:-1pt;margin-right:5pt;background:transparent}
.dot.on{background:var(--ink)}
.nm2{font-size:8pt;color:var(--ink-2)}
td .dot.on+.nm2{font-weight:600;color:var(--ink)}
.maps th.tc,.maps td.tc{text-align:center}
.maps td{padding:3pt 0;vertical-align:middle}
.maps td.pl{font-size:8.6pt;width:36%;padding-right:6pt}
.maps td.tc span{display:block;font-size:7.4pt;color:var(--ink-2);line-height:1.2;margin-top:1pt}
.maps svg{display:block;margin:0 auto}
.t3{fill:#15161B}.tl{fill:#fff;stroke:#15161B;stroke-width:1.1}.ta{fill:#DEDBD0}
.key{margin-top:7pt;font-size:8pt;color:var(--ink-2)}
.key svg{vertical-align:-1pt;margin:0 3pt 0 8pt}.key svg:first-child{margin-left:0}
.sbaT td{font-size:8.2pt;padding:3.5pt 5pt 3.5pt 0}
.sbaT td.mt2{white-space:nowrap}
.sbaT td.mt2 i{display:inline-block;width:4.2pt;height:7pt;margin-right:1pt;background:#DEDBD0}
.sbaT td.mt2 i.on{background:var(--ink)}
.sbaT .rv{font-size:7.6pt;color:var(--ink-2)}
.sbaT td.r,.sbaT td.rv{white-space:nowrap}
.q{color:var(--ink-3)}
u{text-decoration:none}
.sbaT u,.comp u{font-weight:600;font-size:6.8pt;border:1px solid var(--ink-3);border-radius:2pt;padding:0 3pt;margin-left:3pt}
.callout{margin:11pt 0 0;padding:8pt 12pt;background:#E9E8E4;border-left:4px solid var(--lime);font-size:9pt;color:var(--ink-2)}
.callout b{color:var(--ink);font-weight:600}
table.comp td{font-size:8.6pt;padding:3.4pt 8pt 3.4pt 0;white-space:nowrap}
table.comp td:first-child{width:30%}
table.comp .bc{width:26%}
table.plan td{padding:4pt 8pt 4pt 0;font-size:8.2pt;vertical-align:top;line-height:1.35}
table.plan td:first-child{font:300 15pt/1 Montserrat,sans-serif;color:var(--ink-3);width:.34in}
table.plan td:nth-child(2){width:32%;font-weight:600}
table.plan td:nth-child(3){width:35%}
table.plan td:nth-child(4){width:14%}
table.plan td.see{color:var(--ink-3);font-size:7.8pt;white-space:nowrap}
table.plan tr.first td:first-child{border-left:4px solid var(--lime);padding-left:6pt}
ol.steps{list-style:none;margin:6pt 0 0;padding:0}
ol.steps>li{display:grid;grid-template-columns:.5in 1fr;padding:8pt 0;border-top:1.2pt solid var(--ink)}
ol.steps .sn{font:300 24pt/1 Montserrat,sans-serif;color:var(--ink-3)}
ol.steps b{display:block;font:500 11.5pt/1.3 Montserrat,sans-serif}
ol.steps p{margin:2pt 0 0;color:var(--ink-2);font-size:9.2pt}
ol.steps.tight>li{padding:5pt 0}
ul.draft{margin:5pt 0 0;padding-left:13pt;color:var(--ink-2);font-size:9pt}
ul.draft li{margin:0 0 2pt}
.own{margin:10pt 0 0;font-size:9.2pt;color:var(--ink-2)}
.own b{color:var(--ink);font-weight:600}
.rep{display:grid;grid-template-columns:repeat(3,1fr);gap:0 16pt;border-top:1px solid var(--hair)}
.rep>div{padding:8pt 0;border-bottom:1px solid var(--hair)}
.rep b{display:block;font:300 22pt/1 Montserrat,sans-serif;letter-spacing:-.02em}
.rep span{display:block;margin-top:4pt;font-size:8.6pt;color:var(--ink-2)}
.goahead{margin-top:14pt;background:#111214;color:#fff;padding:16pt 22pt;display:grid;grid-template-columns:auto 1fr;gap:0 26pt;align-items:end}
.goahead .label{color:#9A9BA1;margin:0 0 6pt}
.goahead .big{font:300 20pt/1.2 Montserrat,sans-serif;margin:0}
.goahead .note2{margin:0;color:#C8C9CC;font-size:9.4pt}
table.wrong{margin-top:8pt}
table.wrong td{font-size:8.6pt;vertical-align:top}
`;

// REPORT_CSS: the print system of the report analysis-copy.mjs builds (PDF-DESIGN, 2026-12-23). The old copy above keeps its own CSS.
//  1 page     US Letter, one margin of .7in on every side; the running head and foot stand inside it
//  2 rows     everything runs across the full width in ruled rows; columns stand only inside a row, so no column is ever left empty beside a full one
//  3 height   a row is as high as its content; the drawing takes what a page has left, between the least and the greatest height the builder gives it
//  4 sizes    five: 9 (captions, heads of tables, furniture), 10.25 (text), 14 (first lines, findings, titles of rows), 24 (headlines, figures), 96 (the one hero of a page)
//  5 kinds    one size for each kind of text on every page of every report; a section that comes second on its page is set one step smaller in every part: 14 for 24, 24 for 96
//  6 faces    Montserrat light for headlines and figures, Open Sans for text; figures are tabular
//  7 colour   paper is the ground, ink the text, ink-2 the second voice, bar the others in a drawing
//  8 lime     one meaning: the client's own row or bar, and the first thing to do; never on a bar where more is worse
//  9 black    one panel on the cover (the finding and its proof) and one on the last page (go ahead)
// 10 pages    the number page, the ladder, the dots, the map, the plan, the way we work: one grid, the data picks the composition
export const REPORT_CSS = `
:root{--paper:#F4F2EC;--ink:#15161B;--ink-2:#42444B;--ink-3:#63656C;--bar:#8B8D91;--lime:#A8D41A;--hair:#BDBBB3;--t1:9pt;--t2:10.25pt;--t3:14pt;--t4:24pt;--t5:96pt;--m:.7in;--g:20pt}
@page{size:Letter;margin:0}
*{box-sizing:border-box}
html,body{margin:0;background:#DAD8D0;color:var(--ink);font:400 var(--t2)/1.45 "Open Sans",Arial,sans-serif;font-variant-numeric:tabular-nums lining-nums;-webkit-print-color-adjust:exact;print-color-adjust:exact;-webkit-text-size-adjust:none;text-size-adjust:none}
section{position:relative;width:8.5in;height:10.99in;overflow:hidden;background:var(--paper);padding:.78in var(--m) .74in;margin:0 auto 16px;break-after:page;page-break-after:always}
section:last-child{break-after:auto;page-break-after:auto;margin-bottom:0}
${steps.join("\n")}
@media screen{body{padding:16px 0}section{box-shadow:0 1px 8px rgba(0,0,0,.18)}}
@media print{html,body{background:var(--paper)}section{margin:0;box-shadow:none}section.cover{background:#fff;box-shadow:0 .02in 0 #fff}}
p,h1,h2,h3,ul,ol{margin:0;padding:0}
ul,ol{list-style:none}
p,li,td{text-wrap:pretty}
.rh,.rf{position:absolute;left:var(--m);right:var(--m);display:flex;justify-content:space-between;font:400 var(--t1)/1 "Open Sans",sans-serif;color:var(--ink-3)}
.rh{top:.4in}.rf{bottom:.4in}
.rh .nm,.rf b{font-weight:600;color:var(--ink)}
.label,.caps,th{font:600 var(--t1)/1.3 "Open Sans",sans-serif;letter-spacing:.05em;text-transform:uppercase;color:var(--ink-3)}
h2{font:300 var(--t4)/1.18 Montserrat,Arial,sans-serif;letter-spacing:-.015em;text-wrap:balance;padding-right:.55in}
h3{font:500 var(--t3)/1.3 Montserrat,Arial,sans-serif}
.num>b,.rep>div>b,.have b,.back .i,.opener .i,.n,.key b{font:300 var(--t4)/1.05 Montserrat,sans-serif;letter-spacing:-.02em;color:var(--ink)}
.n small,.hero small,.num small,.have small,.rep small{font-size:var(--t3);letter-spacing:0;margin-left:.15em}
.up{display:block}.up::first-letter{text-transform:uppercase}
/* n of m as marks, one for each: the counted ones filled */
.marks{display:flex;flex-wrap:wrap;gap:4pt;margin:6pt 0}
.marks i{width:8pt;height:8pt;border-radius:50%;border:.9pt solid var(--ink-3)}
.marks i.on{background:var(--ink);border-color:var(--ink)}
.marks.big{gap:10pt 0;display:grid;grid-template-columns:repeat(20,1fr)}
.marks.big i{width:16pt;height:16pt;border-width:1pt}
.track{display:block;height:5pt;background:#DAD7CD;margin:7pt 0}
.track i{display:block;height:100%;background:var(--ink)}
/* the client's figure and the strongest rival's */
.vs i{display:block;height:6pt;background:var(--bar);margin-bottom:3pt}
.vs i.me{background:var(--lime)}
.vs p{display:flex;gap:8pt;font-size:var(--t1);color:var(--ink-2);margin-top:5pt}
.vs p b{font-weight:600;color:var(--ink)}
/* the cover: the quiet space stands under the logo; the finding and its proof are one block */
section.cover{background:#fff;padding:0;color:#111214}
.cv{height:100%;padding:var(--m) var(--m) .62in;display:flex;flex-direction:column}
.cover .logo{height:.32in;align-self:flex-start;margin-left:-4pt;filter:invert(1) grayscale(1) brightness(0)}
.cover .title{margin-top:auto;padding-bottom:24pt}
.cover .who{font:400 var(--t4)/1.18 Montserrat,sans-serif;letter-spacing:-.015em;text-wrap:balance;margin-bottom:7pt}
.cover h1,.cover .when{font:400 var(--t3)/1.4 Montserrat,sans-serif;color:var(--ink-2)}
.cover .panel{margin-right:calc(var(--m)*-1);background:#111214;color:#fff;padding:.42in var(--m) .44in .45in}
.cover .panel .caps{color:#A9AAAF;margin-bottom:10pt}
.cover .panel .lead{font:300 var(--t4)/1.28 Montserrat,sans-serif;letter-spacing:-.01em;text-wrap:balance}
.cover .hero{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 18pt;margin-top:40pt}
.cover .hero b{font:300 var(--t5)/.8 Montserrat,sans-serif;letter-spacing:-.045em;white-space:nowrap;margin-left:-.015em}
.cover .hero b small{font-size:var(--t4);letter-spacing:-.01em;margin-left:.35em}
.cover .hero.word b{font-size:var(--t4);line-height:1.2;white-space:normal;margin:0}
.cover .hero span.l{font:400 var(--t3)/1.35 Montserrat,sans-serif;color:#D6D7D9;flex:1 1 200pt;max-width:19em;text-wrap:balance}
.cover .panel .marks{margin:24pt 0 0}
.cover .panel .marks i{border-color:#85878C}.cover .panel .marks i.on{background:#fff;border-color:#fff}
.cover .panel .vs{margin-top:26pt}
.cover .panel .vs i{height:14pt;margin-bottom:5pt;background:#6D6F75}.cover .panel .vs i.me{background:var(--lime)}
.cover .panel .vs p{font-size:var(--t2);color:#D6D7D9;margin-top:7pt}.cover .panel .vs p b{color:#fff}
.cover .nums{display:grid;grid-template-columns:1fr 1fr;gap:0 var(--g);margin-top:26pt}
.cover .nums.single{grid-template-columns:1fr}.cover .single .num{display:grid;grid-template-columns:1fr 1fr;gap:0 var(--g)}.cover .single .num>b,.cover .single .num>span{grid-column:1}.cover .single .vs{grid-area:1/2/3/3;align-self:center}
.cover .num{border-top:.75pt solid var(--ink);padding-top:10pt}
.cover .num>b,.cover .num>span{display:block}
.cover .num>span{color:var(--ink-2);margin:3pt 0 9pt}
/* a page */
.in{height:100%;display:flex;flex-direction:column}
.shead{border-top:1.5pt solid var(--ink);padding-top:7pt;margin-bottom:9pt}
.lede{font:400 var(--t3)/1.4 "Open Sans",sans-serif;color:var(--ink-2);margin-top:6pt;text-wrap:balance}
.shead.also{margin-top:26pt}
.shead.next{border-top-width:.75pt;margin:20pt 0 5pt}
.shead.next+h2{font:500 var(--t3)/1.3 Montserrat,Arial,sans-serif;letter-spacing:0}
.shead.next+h2+.lede{font-size:var(--t2);line-height:1.45;margin-top:4pt}
/* the parts of a section are rows of the page itself: each wants its greatest height (--x) and gives it up, down to its content, when the page is full */
.body:not(.map){display:contents}
.body>*,.body.map{margin-top:15pt}
.map>*{margin-top:0}
.readat{margin-top:8pt;font-size:var(--t1);color:var(--ink-3)}
/* the hero of a page: the client's own figure */
.body.lead .hero{flex:0 1 206pt;min-height:min-content}.body.lead .hero.bare{flex-basis:116pt}.hero:has(.lede){grid-template-columns:auto 1fr;gap:0 30pt;align-items:last baseline}.hero .lede{margin:0;max-width:22em}
.body .hero{border-top:.75pt solid var(--ink);padding:14pt 0 0;display:grid;align-content:center;gap:10pt var(--g)}
.body .hero.two{grid-template-columns:repeat(2,minmax(0,1fr))}
.body .hero>div>b{display:block;font:300 var(--t4)/1 Montserrat,sans-serif;letter-spacing:-.02em;white-space:nowrap}
.body.lead .hero>div>b{font-size:var(--t5);line-height:.86;letter-spacing:-.045em;margin-left:-.02em}
.body .hero .vs{margin-top:14pt}
.body:not(.lead) .hero{border:0;padding:0;grid-template-columns:auto 1fr;align-items:center}
.body:not(.lead) .hero .marks{grid-column:2;margin:0;justify-content:space-between}
.body:not(.lead) .hero .marks i{width:11pt;height:11pt}
.body.lead .hero>div small{font-size:var(--t4);letter-spacing:-.01em;margin-left:.3em}
.body .hero .marks{grid-column:1/-1;margin:0}
/* the drawings */
.fig{position:relative;flex:0 1 var(--x);min-height:var(--h);container-type:size}
.fig.still{flex:none;height:var(--h);container-type:normal}
.fig svg{position:absolute;left:0;top:0;overflow:visible}
.chart .bar{height:var(--b)}
.chart rect.bar{height:var(--b)}
.chart .up{transform:translateY(calc(var(--b)/-2))}
.chart text{fill:var(--ink);font:400 10.25pt "Open Sans",sans-serif;font-variant-numeric:tabular-nums}
.chart .ct{font:500 10.25pt Montserrat,sans-serif}
.chart .cs{font-size:9pt;fill:var(--ink-2)}
.chart .ch{font-size:9pt;font-weight:600;fill:var(--ink-3)}
.chart .cb{font-weight:600}
.chart .cn{font:300 24pt Montserrat,sans-serif;letter-spacing:-.02em}
.chart .cm{font:400 14pt Montserrat,sans-serif}
.chart .cy{font-weight:600}
.map{display:grid;grid-template-columns:282pt 1fr;gap:15pt var(--g)}
.map>*{grid-column:1/-1}
.map>.fig.field{grid-area:1/1}
.map>.key{grid-area:1/2;margin-top:46pt;align-self:start}.body.map{flex:none}
.map>.corner{grid-area:1/2;align-self:end}
.key li{display:grid;grid-template-columns:20pt 1fr auto;align-items:center;border-top:.75pt solid var(--hair);height:27pt}
.key i{width:10pt;height:10pt;background:var(--ink)}.key i.s1{background:var(--hair)}.key i.s2{border:.9pt solid var(--bar);background:linear-gradient(to top right,transparent 45%,var(--bar) 45% 55%,transparent 55%),linear-gradient(to bottom right,transparent 45%,var(--bar) 45% 55%,transparent 55%)}
.key b{font:400 var(--t3)/1 Montserrat,sans-serif;letter-spacing:0}
/* the points: facts under their figure, or text */
.pts{display:grid;gap:0 var(--g)}
.pts.c2{grid-template-columns:1fr 1fr}.pts.c3{grid-template-columns:repeat(3,1fr)}
.pts li{border-top:.75pt solid var(--hair);padding:7pt 0 8pt}
:is(.fig,.tb)+.c1 li:first-child,:is(.fig,.tb)+.c2 li:nth-child(-n+2),:is(.fig,.tb)+.c3 li:nth-child(-n+3){border-top:0;padding-top:0}
.pts .n{display:block;margin:1pt 0 3pt}
.body:not(.lead) .pts .n{font:400 var(--t3)/1.2 Montserrat,sans-serif;letter-spacing:0}
.body:not(.lead) .pts .n small{font-size:var(--t2)}
.pts.rows{flex:1 1 calc(var(--n)*48pt);max-height:calc(var(--n)*90pt);min-height:min-content;align-content:stretch;border-bottom:.75pt solid var(--hair)}
.pts.rows:not(.facts){max-height:calc(var(--n)*66pt)}
.body:has(+.shead.next) .pts.rows{border-bottom:0}
.pts.large{font-size:var(--t3);line-height:1.38}
.pts.rows li{display:grid;grid-template-columns:128pt 1fr;gap:0 var(--g);align-content:center;align-items:center;padding:9pt 0}
.pts.rows .n{grid-area:1/1;margin:0}
.pts.rows li>span{grid-column:2}
.pts.rows .marks,.pts.rows .track{grid-area:2/2;margin:8pt 0 2pt}
.pts.rows .marks{gap:5pt}.pts.rows .marks i{width:14pt;height:14pt}.pts.rows .track{height:14pt}
.pts.rows li.t>span,.pts.rows:not(.facts) li>span{grid-column:1/-1}
.pts.rows .vs{grid-area:2/2;margin-top:8pt}
:is(.fig,.tb)+.rows li:first-child{border-top:0}
.corner .pts{grid-template-columns:1fr}
.corner .pts li{display:grid;grid-template-columns:1fr auto;align-items:center;height:27pt;padding:0}
.corner .pts .n{order:2;margin:0}
/* the tables */
table{width:100%;border-collapse:collapse}
th{text-align:left;vertical-align:bottom;padding:0 12pt 5pt 0;border-bottom:1.5pt solid var(--ink)}
td{padding:5pt 12pt 5pt 0;border-bottom:.75pt solid var(--hair);vertical-align:top}
th:last-child,td:last-child{padding-right:0}
.tb{flex:0 1 var(--x);min-height:min-content;display:flex}
.tb table{height:100%}
.tb th{height:1pt}
.grid td{vertical-align:middle}
.grid .r{text-align:right}
.grid b.v{font:400 var(--t3)/1.2 Montserrat,sans-serif}
.grid tr.you td{font-weight:600}.grid tr.you b.v{font-weight:600}
.ladder td:first-child{width:31%}
.ladder .bar{display:flex;align-items:center;gap:8pt;height:100%}
.ladder .bar{--v:42pt}.ladder .bar i{height:11pt;background:var(--bar);flex:0 0 auto;width:calc((100% - var(--v) - 8pt)*var(--w))}
.ladder .you .bar i,.ladder .yours .bar i{background:var(--lime)}
.lead .ladder .bar{--v:80pt}.lead .ladder .bar i{height:20pt}
.lead .ladder .bar b.v{font:300 var(--t4)/1 Montserrat,sans-serif;letter-spacing:-.02em}
.ladder td:has(.bar),.ladder .b{width:46%}
/* the summary */
.opener,ol.back li,ul.have li{display:grid;grid-template-columns:1.25in 1fr auto;gap:0 12pt;align-items:center}
.opener{margin-top:14pt;min-height:32pt}
.roomy .opener{min-height:58pt}.roomy .opener .vs i{height:18pt}.roomy .opener .marks.big i{width:15pt;height:15pt}.roomy>h3{margin-top:28pt}
.opener .marks.big{margin:0}.opener .marks.big i{width:13pt;height:13pt}
.opener .vs i{height:10pt}
.opener .vs p{font-size:var(--t2)}
.see{color:var(--ink-3);font-size:var(--t2);white-space:nowrap}
.in>h3{margin-top:22pt;padding-bottom:7pt;border-bottom:1.5pt solid var(--ink)}
ol.back,ul.have{flex:var(--n) 1 calc(var(--n)*34pt);max-height:calc(var(--n)*68pt);min-height:min-content;display:grid;grid-auto-rows:minmax(min-content,1fr)}
ol.back li,ul.have li{padding:7pt 0;border-bottom:.75pt solid var(--hair);font-size:var(--t3);line-height:1.38}
.back .i,.opener .i{color:var(--ink-3)}
.toc{flex:var(--n) 1 calc(var(--n)*26.5pt);max-height:calc(var(--n)*30pt);min-height:min-content;display:grid;grid-auto-rows:minmax(min-content,1fr)}
.toc li{display:flex;justify-content:space-between;align-items:center;gap:var(--g);padding:5pt 0;border-bottom:.75pt solid var(--hair)}
ul.have li.w{grid-template-columns:1fr}
ul.have li.w b{margin-bottom:3pt}
.roomy ol.back,.roomy ul.have{max-height:calc(var(--n)*84pt)}
ol.back.own{flex:0 1 auto;max-height:none;grid-auto-rows:auto}ol.back.own li{padding:10pt 0}.dense ol.back.own li{padding:7pt 0}
.cover .hero{row-gap:16pt}.cover .hero b small:first-child,.num b small:first-child,.rep b small:first-child{margin-left:0;margin-right:.22em}
.roomy .toc{max-height:calc(var(--n)*40pt)}
/* the plan: the number of the first fix has its lime bar in the margin, so the numbers stand in one line */
.planw{flex:0 1 calc(20pt + 3*126pt + (var(--n) - 3)*62pt);min-height:min-content;margin-top:16pt;display:flex}
.plan{height:100%}.plan th{height:1pt}
.plan td:first-child{font:300 var(--t3)/1.3 Montserrat,sans-serif;color:var(--ink-3);width:.4in;position:relative}
.plan td:nth-child(2){width:36%;font-weight:600}
.plan td:nth-child(3){color:var(--ink-2)}
.plan td:nth-child(4){width:19.5%;color:var(--ink-2)}
.plan th:last-child,.plan td:last-child{width:.62in;text-align:right;white-space:nowrap}
.plan .n{display:block;margin-bottom:3pt}
.plan tr:nth-child(-n+4) td{padding-top:11pt;padding-bottom:12pt}
.plan tr:nth-child(-n+4) td:first-child{font-size:var(--t4);line-height:1;color:var(--ink)}
.plan tr:nth-child(-n+4) td:nth-child(2){font:500 var(--t3)/1.32 Montserrat,sans-serif;padding-right:18pt}
.plan tr:nth-child(-n+4) td:nth-child(3){color:var(--ink)}
.plan tr:nth-child(4):not(:last-child) td{border-bottom:1.5pt solid var(--ink)}
.plan tr.first td:first-child::before{content:"";position:absolute;left:-13pt;top:0;bottom:0;width:4pt;background:var(--lime)}
/* a plan of nine or ten: less air, the same sizes of text */
.long .plan td{padding-top:4pt;padding-bottom:4pt}.long .plan tr:nth-child(-n+4) td{padding-top:8pt;padding-bottom:9pt}
/* a short plan: each fix a tall row, the figure that pays for it as the hero */
.planw.tall{flex:1 1 auto;display:flex}
.tall .plan{display:flex}.tall .plan tbody{display:flex;flex-direction:column;width:100%}
.tall .plan tr:nth-child(-n+4){flex:1 0 auto}
.tall .plan tr:nth-child(-n+4):not(:has(.n)){flex:0 1 auto;min-height:0}
.tall .plan .vs,.tall .plan .marks{margin:9pt 0 0}.tall .plan .marks{gap:3pt 2.9pt}.tall .plan .marks i{width:7.6pt;height:7.6pt}
.tall .plan tr:nth-child(4):not(:last-child){border-bottom:1.5pt solid var(--ink)}
.tall .plan tr{display:grid;grid-template-columns:.46in 1fr 262pt;gap:0 var(--g);border-bottom:.75pt solid var(--hair);position:relative}
.tall .plan tr:first-child{display:none}
.tall .plan tr:nth-child(2){border-top:1.5pt solid var(--ink)}
.tall .plan tr td,.tall .plan tr:nth-child(4):not(:last-child) td{border:0;padding:0;width:auto}
.tall .plan td:first-child{grid-area:1/1/3/2}
.tall .plan td:nth-child(2){grid-area:1/2;width:auto;padding-right:0}
.tall .plan td:nth-child(3){grid-area:1/3/3/4}
.tall .plan td:nth-child(4){grid-area:2/2;width:auto}
.tall .plan td:last-child{position:absolute;right:0;bottom:15pt;width:auto;color:var(--ink-3)}
.tall .plan td:last-child:not(.nil)::before{content:"Page "}
.tall .plan tr:nth-child(-n+4){padding:16pt 0 15pt;min-height:142pt;grid-template-rows:auto 1fr}
.tall .plan tr:nth-child(-n+4) td{padding:0}
.tall .plan tr:nth-child(-n+4) td:nth-child(4){margin-top:5pt}
.tall .plan tr:nth-child(-n+4) td:last-child{right:auto;left:calc(.46in + var(--g))}
.tall .plan tr:nth-child(n+5) td:nth-child(4),.tall .plan tr:nth-child(n+5) td:last-child{color:var(--ink-3)}
.tall .plan tr:nth-child(-n+4) td:nth-child(3){padding-right:0}
.tall .plan tr:nth-child(-n+4) .n{font-size:var(--t5);line-height:.84;letter-spacing:-.045em;margin:0 0 9pt -.02em;white-space:nowrap}
.tall .plan tr:nth-child(-n+4) .n small{font-size:var(--t4);letter-spacing:-.01em;margin-left:.3em}
.tall .plan tr:nth-child(n+5){padding:10pt 0}
.tall .plan tr:nth-child(n+5) td:nth-child(3){padding-right:52pt}
.tall .plan tr.first td:first-child::before{top:-16pt;bottom:-15pt}
.tall .plan tr:nth-child(-n+4):not(:has(.n)) td:last-child{position:static;grid-area:3/2;text-align:left;margin-top:3pt}
.close:not(.tall) .plan tr:nth-child(-n+4) td{padding-top:7pt;padding-bottom:7pt}.close:not(.tall) .plan tr:nth-child(n+5) td{padding-top:5pt;padding-bottom:5pt}.close:not(.tall) .plan tr:nth-child(-n+4) .n{font-size:var(--t3)}.close:not(.tall){margin-top:8pt}
.close.tall .plan tr:nth-child(-n+4){padding:9pt 0 8pt;min-height:0;max-height:none}.close.tall .plan tr:nth-child(-n+4) .n{font-size:var(--t4);line-height:1.05;letter-spacing:-.02em;margin-bottom:4pt}.close.tall .plan tr:nth-child(-n+4) .n small{font-size:var(--t3);letter-spacing:0}.close.tall .plan tr:nth-child(n+5){padding:7pt 0}.close.tall .plan tr:nth-child(-n+4) td:last-child{bottom:8pt}.close.tall .plan tr.first td:first-child::before{top:-9pt;bottom:-8pt}
/* a plan of one or two fixes: the numbers we report against stand under it, a row each, drawn beside the strongest rival's */
.planw.short{flex:0 1 auto}
.in .short~.rep{flex:1 1 calc(var(--n)*70pt);max-height:calc(var(--n)*126pt);min-height:min-content;grid-template-columns:1fr;grid-auto-rows:minmax(min-content,1fr);gap:0}
.short~.rep>div{display:grid;grid-template-columns:calc(.46in + 128pt) 1fr;gap:6pt var(--g);align-content:center;align-items:baseline;padding:9pt 0;border:0;border-bottom:.75pt solid var(--hair)}
.short~.rep>div>span{margin:0;font-size:var(--t3);line-height:1.38;color:var(--ink)}
.short~.rep .vs{grid-column:2;margin:0}.short~.rep .vs i{height:12pt}
/* the last page */
ol.steps{margin-top:14pt;flex:0 1 430pt;min-height:min-content;display:grid;align-content:stretch}
ol.steps>li{border-top:.75pt solid var(--hair);padding:6pt 0 7pt;display:grid;grid-template-columns:.46in 122pt 1fr;gap:0 12pt}
ol.steps>li:first-child{border-top:1.5pt solid var(--ink)}
ol.steps .sn{font:300 var(--t4)/1 Montserrat,sans-serif;color:var(--ink-3)}
ol.steps b{font:500 var(--t3)/1.4 Montserrat,sans-serif}
ol.steps p{margin-top:2pt}
ul.draft li{margin-top:3pt;color:var(--ink-2)}
.rep{display:grid;grid-template-columns:repeat(3,1fr);gap:0 var(--g);padding-top:11pt}
.rep.r2{grid-template-columns:1fr 1fr}.rep.r1{grid-template-columns:1fr}
.rep>div>span{display:block;margin-top:4pt;color:var(--ink-2)}
.goahead{margin-top:auto;background:#111214;color:#fff;padding:15pt 24pt 16pt}
.steps~.rep{margin-bottom:10pt}
.steps~h3{margin-top:9pt}
.goahead .label{color:#A9AAAF;margin-bottom:6pt}
.goahead .big{font:300 var(--t4)/1.2 Montserrat,sans-serif;letter-spacing:-.01em}
.goahead .write{font:300 var(--t4)/1.2 Montserrat,sans-serif;letter-spacing:-.01em;margin-top:2pt}
.goahead .note2{margin-top:8pt;color:#D6D7D9}
.goahead .note2 b{font-weight:600;color:#fff}
/* a page fuller than a sheet: less air, the same sizes of text */
.dense .body>*,.dense .body.map{margin-top:10pt}.dense .map>:not(.key){margin-top:0}.dense .shead.next{margin-top:13pt}
.dense .fig:not(.still){min-height:calc(var(--h)*.96)}
.dense .body.lead .hero{padding-top:7pt}.dense .hero .vs{margin-top:9pt}.dense .marks{margin:4pt 0}
.dense td{padding-top:3pt;padding-bottom:3pt}
.dense .pts li{padding:5pt 0}
.dense .body .hero{padding-top:9pt}
`;

export function buildPages(ctx) {
  const { D, S, fmt, w, std, fixes, branches, draft, logoUrl, fontsUrl, client } = ctx;
  const NAME = D.biz.name, home = D.biz.home, MONTH = D.month;
  const sheet = [], seenRows = new Set();
  const add = (row) => { const k = row.join("\u0001"); if (!seenRows.has(k)) { seenRows.add(k); sheet.push(row); } }; // an identical row is one row
  let page = 0;
  const clean = (s) => String(s).replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[\t\r\n]+/g, " ").trim();
  const plain = (s) => String(s).replace(/[\u2014\u2013]/g, "-"); // text from the run: a dash becomes "-" (R4's gate stops any other)
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const andList = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  // cite: ONE sheet row for one drawn value: the sources of D[key] that `pick` keeps, joined with " | " in the five source columns; the label is not cut
  const recsOf = (key, pick) => [].concat(key).flatMap((k) => S[k] || []).filter((s) => !pick || s.where.includes(pick) || s.value.includes(pick));
  const cite = (key, printed, label, pick) => {
    const recs = recsOf(key, pick);
    if (!recs.length) throw new Error(`build: no source for ${key}${pick ? ` matching ${pick}` : ""}`);
    const j = (f) => recs.map((s) => clean(s[f])).join(" | ");
    add([page, plain(label), clean(printed), j("file"), j("where"), j("value"), j("measured"), j("kind")]);
  };
  const calc = (printed, label, how) => add([page, plain(label), clean(printed), "(computed)", how, clean(printed), "(computed)", "COMPUTED"]);
  // TX: a text the page prints that is drawn from a file: the text exactly as printed gets ONE sheet row of kind text (file, where and value there from the source the data layer recorded for the key); returns the html text
  const TX = (key, shown, label, pick) => {
    const t = plain(shown);
    const recs = recsOf(key, pick);
    if (!recs.length) throw new Error(`build: no source for ${key} matching ${pick}`);
    const j = (g) => plain(recs.map((x) => clean(x[g])).join(" | ")); // a dash of the run's own text is a hyphen in the sheet too (the dash gate refuses any other)
    add([page, plain(label), clean(t), j("file"), j("where"), j("value"), j("measured"), "text"]);
    return esc(t);
  };
  const labelled = (key) => Boolean(client.labels && client.labels[key]); // a product the client file names in its own words is the client file's wording, not a text of the run
  const prod = (key, shown, label) => (labelled(key) ? esc(plain(shown)) : TX("textProducts", shown, label, `service=${key}]`));
  const city = (c, label) => TX("textPlaces", c, label, `cityName=${c}]`);
  const rname = (r, label) => (r.printFrom === "client" ? esc(plain(r.printName)) : TX("textRival", r.printName, label, `domain=${r.domain}]`)); // a name the client file wrote is its wording
  // BR: a NEW sentence of an other branch: its text is in client-copy/other-branches.json (read by the command, checked by the gate new words); each {value} is filled with html the page already made
  const BR = (id, vals) => { const t = branches && branches[id]; if (typeof t !== "string") stop(`STOP: other-branches.json has no sentence ${id}`); return t.split(/(\{[^}]+\})/).map((p) => { const m = /^\{([^}]+)\}$/.exec(p); if (!m) return esc(p); if (!(m[1] in vals)) stop(`STOP: other-branches.json ${id} names {${m[1]}} and the page gives no value for it`); return vals[m[1]]; }).join(""); };
  const noun = (n, one, many) => (n === 1 ? one : many); // R-b: a count of one takes the singular noun
  const miss = (v) => v === null || v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v));
  // P: draw a value read from D[key] (never null) and give it a row; returns the html text
  const P = (key, shown, label, pick) => { if (miss(shown)) stop(`STOP: page ${page}, ${label}: the value is missing`); const t = plain(typeof shown === "number" ? fmt(shown) : shown); cite(key, t, label, pick); return esc(t); };
  // PC: the same for a value the build computes (a sum's total): file "(computed)"
  const PC = (shown, label, how) => { if (miss(shown)) stop(`STOP: page ${page}, ${label}: the value is missing`); const t = plain(shown); calc(t, label, how); return esc(t); };
  // sum: one row per addend ([part label, value, key, pick]) and one row for the total, label "<label> (addend: <part>)"
  const sum = (label, parts) => { let t = 0; for (const [pl, v, key, pick] of parts) { if (miss(v)) stop(`STOP: page ${page}, ${label}: the addend ${pl} is missing`); cite(key, fmt(v), `${label} (addend: ${pl})`, pick); t += v; } calc(fmt(t), label, `sum of the ${parts.length} addends above`); return t; };
  // the local ranking of pages 2 and 5 (job LOCALPAGES): the step import-local-rank first (per search, the Google and Bing position), the grid second (D.mapTiles, as before); with neither, no local part and no word about it
  const LRROWS = D.localRank && D.localRank.source === "import-local-rank" ? D.localRank.seeds.filter((s) => [s.google, s.bing].some((e) => e.status === "ranked" || e.status === "not found")).slice(0, 5) : [];
  const LRHAS = LRROWS.length > 0, GRID = !LRHAS && Boolean(D.mapTiles);
  const lrCell = (q, e, name) => (e.status === "ranked" ? `Position ${P("localRank", e.position, `${name} position, ${q}`)}` : e.status === "not found" ? "Not in the list" : "");
  const lrTable = (title) => `<h3 class="mt">${title}</h3><table class="grid"><tr><th>The search</th><th>Google</th><th>Bing</th></tr>${LRROWS.map((s, i) => `<tr><td class="qq">${TX("localRank", s.query, `local search ${i + 1}`, s.query)}</td><td>${lrCell(s.query, s.google, "Google")}</td><td>${lrCell(s.query, s.bing, "Bing")}</td></tr>`).join("")}</table>`;
  const rh = () => `<div class="rh"><span class="nm">${TX("biz", NAME, "business name, running head", NAME)}</span><span>SEO, AI search and local audit, ${esc(MONTH)}</span></div>`;
  const rf = (n) => `<div class="rf"><span>Prepared by Omnikom</span><b>${n} / @@TOTAL@@</b></div>`;
  // a section with no data is left out, and a page that needs it is left out with it (never an empty page): the pages that stay are numbered 1, 2, 3 ... and every "page N" in a text follows
  const omitted = [];
  const has = (k) => D[k] !== null && D[k] !== undefined;
  const NEEDS = { 2: ["serp", "ai", "demand", "topDemand", "productPages", "googleAi"], 3: ["sitesRead", "rivals"], 5: ["topDemand", "rating", "directories", "addresses"], 6: ["rivals", "linkPlaces", "ourLinks"], 4: ["ai", "aiGrid", "aiInstead", "googleAi", "productPages"] };   // a page whose source section was left out is left out with it
  const inc = {};
  for (const n of [2, 3, 4, 5, 6, 7, 8]) { const lack = (NEEDS[n] || []).filter((k) => !has(k)); inc[n] = lack.length === 0; if (!inc[n]) omitted.push({ section: `page ${n} of the full copy`, reason: `left out: no data for ${lack.join(", ")}` }); }
  const numOf = (l) => 1 + [2, 3, 4, 5, 6, 7, 8].filter((k) => k <= l && inc[k]).length;
  const sheetPage = (n, inner) => { const m = numOf(n); return `<section class="pg" id="p${m}">${rh()}<div class="in">${inner}</div>${rf(m)}</section>`; };
  const head = (label, h, lede) => `<div class="shead"><div class="label">${label}</div></div><h2>${h}</h2>${lede ? `<p class="lede">${lede}</p>` : ""}`;
  const bar = (v, max, cls = "") => `<span class="bar ${cls}"><i style="width:${v <= 0 ? 0 : Math.max(0.8, (v / max) * 100).toFixed(2)}%"></i></span>`;
  // ---- the pages (R2a: 1 and 2). Each: page = n; const pN = (() => { ... })();
  // =============================================================== page 1: the cover
  page = 1;
  const p1 = (() => {
    const sv = D.serp, pp = D.productPages;
    if (sv && (!sv.outside || [...sv.engines].sort().join() !== "bing,google")) stop("STOP: page 1, product searches read from outside your area on Google and Bing: serp.json has a localized capture or an engine other than google and bing");
    if (sv && !(sv.productWithUs < sv.product)) stop("STOP: page 1, the verdict says buyers are shown other companies: every product search already shows your site");
    if (D.sitesRead && D.sitesRead.read === 0) stop("STOP: page 1, rival sites read: no rival site was read");
    const t1 = sv ? P("serp", `${sv.productWithUs} of ${sv.product}`, `${w.product} searches that show your site (of the results pages read)`, "where the query is a product search") : null;
    const t2 = pp ? P("productPages", `${pp.listed} of ${pp.of}`, `${w.products} with a page of their own`) : null;
    const t3 = P("wordsSent", `${D.wordsSent} words`, "words in the first response");
    const nRes = has("nPages") ? P("nPages", D.nPages, "results pages read") : null;
    const nMaps = has("nPoints") ? P("nPoints", D.nPoints, "Maps spots read") : null;
    const nRiv = has("sitesRead") ? P("sitesRead", D.sitesRead.read, "rival sites read") : null;
    const nAi = has("aiAsked") ? P("aiAsked", D.aiAsked, "AI assistants asked") : null;
    const scope = andList([nRes && `${nRes} results pages`, nMaps && `${nMaps} Google Maps spots`, nRiv && `${nRiv} rival sites`, nAi && `${nAi} AI assistants`].filter(Boolean));
    return `<section class="cover" id="p1">
  <img class="logo" src="${logoUrl}" alt="Omnikom">
  <div class="title"><p class="caps">Audit</p><h1>SEO, AI search and local audit</h1><p>${TX("biz", NAME, "business name, cover", NAME)}<br>${P("month", MONTH, "month of the audit")}</p></div>
  ${sv ? '<div class="panel"><p class="caps">What we found</p><p class="lead">Buyers who search for what you sell are shown other companies.</p></div>' : ""}
  <div class="nums">
    ${t1 ? `<div class="num"><b>${t1}</b><span>${w.product} searches on Google and Bing that show your site, read from outside your area</span></div>` : ""}
    ${t2 ? `<div class="num"><b>${t2}</b><span>${w.products} with a page of their own that Google or Bing list</span></div>` : ""}
    <div class="num"><b>${t3}</b><span>in the first response your site sends to Google, Bing and ChatGPT (page ${numOf(3)})</span></div>
  </div>
  <p class="scopeline">${scope} read.</p>
  <div class="meta"><span>Omnikom</span><span>${esc(MONTH)}</span></div>
</section>`;
  })();

  // =============================================================== page 2: the summary
  page = numOf(2);
  const p2 = !inc[2] ? "" : (() => {
    const sv = D.serp, pp = D.productPages, T = D.mapTiles, chat = D.ai.chat, gem = D.ai.gem, topP = D.topDemand;
    const F = GRID ? T.rows.filter((r) => r.cells[0].counts["top three"] === r.cells[0].points) : []; // products with every home spot in the top three, demand order
    const away = GRID ? T.cities.slice(1) : [], bing = (D.directories || []).find((r) => /bing/i.test(r.directory));
    if (!(chat.named > 0)) stop("STOP: page 2, the headline says answers in ChatGPT: ChatGPT names the business on no question");
    const stars = D.rating ? starsHold(D.rating.rating) : false; // STARS: the rating is a number of STARS_MIN (rules module) or more; otherwise the copy says nothing about stars
    if (sv.nameFirst === 0) stop(`STOP: page 2, the name searches under what you already have going for you: your site comes first on none of the ${sv.name} results pages for your name`);
    if (GRID && !F.length) stop(`STOP: page 2, what already works: no ${w.product} has every ${home} spot in the top three`);
    const fList = andList(F.map((f) => f.lower));
    const homeTop = GRID ? sum(`${home} spots in the top three, ${fList}`, F.map((f) => [f.lower, f.cells[0].counts["top three"], "mapTiles", "query=" + f.cells[0].query])) : 0;
    const homeOf = GRID ? sum(`${home} spots read, ${fList}`, F.map((f) => [f.lower, f.cells[0].points, "mapTiles", "query=" + f.cells[0].query])) : 0;
    if (D.directories && (!bing || bing.status !== "listed")) stop("STOP: page 2, your business on Bing Places: the Bing directory is not listed");
    const lines = [
      ...(stars ? [[P("rating", D.rating.rating, "Google rating", "reviews.rating"), `Google rating, from ${P("rating", D.rating.reviews, "Google reviews")} reviews`]] : []),
      ...(GRID ? [[PC(`${homeTop} of ${homeOf}`, `${home} spots in the top three (sum)`, "sum, see the rows of this page"), `${city(home, "city, spots in the top three")} spots where Google Maps puts you in its top three, ${andList(F.map((f) => `for ${prod(f.key, f.lower, "product, spots in the top three")}`))}`]] : []),
      [P("ai", `${chat.named} of ${chat.questions}`, "ChatGPT questions that name you", "summary.engines[engine=chatgpt]"), "questions to ChatGPT answered with your name"],
      [P("serp", `${sv.nameFirst} of ${sv.name}`, "searches for your name where your site is first", "holds the business's name"), "results pages for your name where your site comes first"],
      ...(bing ? [[P("directories", upperFirst(bing.status), "Bing Places", `directory=${bing.directory}`), "your business on Bing Places"]] : []),
    ];
    const awayTop = GRID ? sum(`${andList(away)} spots in the top three`, T.rows.flatMap((r) => r.cells.slice(1).map((c) => [`${r.product}, ${c.city}`, c.counts["top three"], "mapTiles", "query=" + c.query]))) : 0;
    const awayOf = GRID ? sum(`${andList(away)} spots read`, T.rows.flatMap((r) => r.cells.slice(1).map((c) => [`${r.product}, ${c.city}`, c.points, "mapTiles", "query=" + c.query]))) : 0;
    if (GRID && (!away.length || awayTop >= awayOf)) stop("STOP: page 2, away cities: there is none, or the business is in the top three at every spot");
    if (pp.listed >= pp.of) stop(`STOP: page 2, what holds you back: every ${w.product} has a page`);
    if (gem.named >= gem.questions || D.googleAi.named >= D.googleAi.total) stop("STOP: page 2, Gemini and Google's AI answers: one of them already names the business on every question");
    const bad = [
      `Google and Bing list ${pp.listed === 0 ? "none" : "only " + P("productPages", pp.listed, `${w.products} listed`)} of your ${P("productPages", pp.of, w.products)} ${w.products}. <em>Page ${numOf(3)}</em>`,
      `Gemini names you on ${P("ai", `${gem.named} of ${gem.questions}`, "Gemini questions that name you", "summary.engines[engine=gemini]")} questions, and Google's AI answers on ${P("googleAi", `${D.googleAi.named} of ${D.googleAi.total}`, "Google AI answers that name you")} pages. <em>Page ${numOf(4)}</em>`,
            ...(GRID ? [`In ${andList(away.map((c) => city(c, "city, away spots in the top three")))}, Google Maps puts you in its top three at ${PC(`${awayTop} of ${fmt(awayOf)}`, "away spots in the top three", "sum, see the rows of this page")} spots. <em>Page ${numOf(5)}</em>`] : []),
    ];
    if (D.demand.length < 2) stop("STOP: page 2, what buyers search for: fewer than two products");
    const maxD = Math.max(...D.demand.map((r) => r.value));
    const dem = D.demand.map((d) => `<tr><td>${prod(d.key, d.product, "product, what buyers search for")}</td><td class="bc">${bar(d.value, maxD)}</td><td class="r">${P("demand", d.value, `Bing demand, ${d.product}`, `query=${d.key}&`)}</td><td class="r state">${P("demand", d.page ? "Listed" : "No page", `page of its own, ${d.product}`, "servicesMissing")}</td></tr>`).join("");
    const PICK = "where the query is a product search";
    const h = stars ? `You have ${P("rating", D.rating.rating, "rating")} stars and answers in ChatGPT, and still ${P("serp", `${sv.productWithUs} of ${sv.product}`, `${w.product} searches that show you`, PICK)} ${w.product} searches show you.` : BR("p2-headline-chatgpt-only", { x: P("serp", sv.productWithUs, `${w.product} searches that show you`, PICK), y: P("serp", sv.product, `${w.product} searches read`, PICK), product: esc(w.product) });
    return sheetPage(2, `${head("Summary", h, stars ? "You are easy to trust and hard to find." : "")}
  <div class="two cols2">
    <div><h3>What you already have going for you</h3><ul class="have">${lines.map(([b, s]) => `<li><b>${b}</b><span>${s}</span></li>`).join("")}</ul></div>
    <div><h3>What holds you back</h3><ol class="back">${bad.map((t) => `<li>${t}</li>`).join("")}</ol></div>
  </div>
  ${GRID ? `<p class="note">${esc(LATER_LABEL)}</p>` : ""}${LRHAS ? lrTable("Where you stand when buyers search Google and Bing near you") : ""}
  <h3 class="mt">What buyers search for, and the page you have for it</h3>
  <table class="dem"><tr><th>${esc(upperFirst(w.product))}</th><th></th><th class="r">Bing, ${P("demandDays", D.demandDays, "days")} days</th><th class="r">Page of its own</th></tr>${dem}</table>
  <p class="note">${P("topDemand", `${topP.share}%`, `share of demand, ${topP.product}`)} of the demand for your ${pp.of} ${w.products} is for ${prod(topP.key, topP.product, "most searched product, summary note")}. Bing's own figure for ${TX("demandWhere", D.demandWhere, "where Bing's figure is for")}: how often it showed results for each search.</p>`);
  })();

  const rt = (s) => esc(plain(s)); // text from the run
  const fixesOl = (items) => `<h3>What to do</h3><ol class="fixes">${items.map(([b, s]) => `<li><div><b>${b}</b><span>${s}</span></div></li>`).join("")}</ol>`;

  // =============================================================== page 3: SEO
  page = numOf(3);
  const p3 = !inc[3] ? "" : (() => {
    const SL = D.serpLists, topP = D.topDemand;
    if (D.wordsSent !== 0) stop("STOP: page 3, the first thing your site sends is a blank page: the home page's first response holds words");
    if (!D.sitesRead.allSend) stop("STOP: page 3, every rival site we read sends its words at once: one of them sends none");
    if (!D.sitemapIsHome || D.sitemapPages !== 0) stop("STOP: page 3, your list of pages is a copy of the home page: the list the site gives Google is not one");
    if (D.notFoundStatus !== 200) stop(`STOP: page 3, a wrong address does not say page not found: it answers ${D.notFoundStatus}`);
    const tagOf = (...a) => { try { return ruleTag(...a); } catch (e) { stop(`STOP: page 3, the tag of a result: ${e.message}`); } };
    let tagged = 0, total = 0;
    const listHtml = (eng) => {
      const L = SL[eng];
      if (L.localized) stop(`STOP: page 3, ${eng} results read from outside your area: the capture of "${SL.query}" is localized`);
      if (L.ours !== null) stop(`STOP: page 3, none of the results is the business: ${eng} lists it at position ${L.ours}`);
      const rows = L.first5.map((r) => {
        const tag = tagOf(r.domain, D.approvedSet, w.otherKind);
        if (tag !== null && tag !== "government" && tag !== w.otherKind) stop(`STOP: page 3, ${eng} position ${r.position}, ${r.domain}: its tag is "${tag}", the headline counts only the government and "${w.otherKind}"`);
        if (tag !== null) tagged++;
        total++;
        const pk = (g) => `engine=${eng}&device=desktop].organic[position=${r.position}].${g}`;
        const main = r.title ? TX("textSerp", r.title, `${eng} result title, position ${r.position}`, pk("title")) : TX("textSerp", r.domain, `${eng} result domain shown as the title, position ${r.position}`, pk("domain"));
        return `<li><span class="pos">${P("serpLists", r.position, `${eng} position`, `engine=${eng}&`)}</span><div class="rt"><b>${main}</b><small>${TX("textSerp", r.domain, `${eng} result domain, position ${r.position}`, pk("domain"))}${tag !== null ? ` <u>${esc(tag)}</u>` : ""}</small></div></li>`;
      }).join("");
      return `<div class="serp"><div class="serp-h">${upperFirst(eng)}, read from outside your area</div><ol>${rows}<li class="me"><span class="pos"></span><div class="rt"><b>${TX("biz", NAME, `business name, your row in the ${eng} list`, NAME)}</b><small>not among the ${P("serpLists", L.read, `results read on ${eng}`, `engine=${eng}&`)} results read</small></div></li></ol></div>`;
    };
    const gHtml = SL ? listHtml("google") : "", bHtml = SL ? listHtml("bing") : "";
    const bigLine = "The first thing your site sends Google, Bing and ChatGPT is a blank page.";
    const h = !SL ? bigLine : `For "${TX("textSerp", SL.query, "search phrase of the two lists", "engine=google&device=desktop].query")}", ${PC(tagged, `results that are the government or ${w.otherKind}`, "count of the results above that carry a tag")} of the ${PC(total, "results shown", "count of the results above")} results below are the government or ${esc(w.otherKind)}. None is you.`;
    const lede = !SL ? "" : !topP || !inc[2] ? "First five results, read on a computer." : `${P("topDemand", `${topP.share}%`, `share of demand, ${topP.product}`)} of the demand for your ${w.products} is for ${prod(topP.key, topP.product, "most searched product, results lede")} (page ${numOf(2)}). First five results, read on a computer.`;
    const you = D.wordsSent, riv3 = D.rivals.slice(0, 3);
    const maxW = Math.max(...riv3.map((r) => r.words), you);
    const wbars = [`<tr class="you"><td>Your site</td><td class="bc">${bar(you, maxW, "me")}</td><td class="r">${P("wordsSent", you, "words, your site")}</td></tr>`]
      .concat(riv3.map((r) => `<tr><td>${rname(r, "rival named, words in the first response")}</td><td class="bc">${bar(r.words, maxW)}</td><td class="r">${P("rivals", r.words, `words, ${r.printName}`, `sites[domain=${r.domain}]`)}</td></tr>`)).join("");
    const speed = has("lcpS") && has("goodLcpS") && has("lcpStrategy");
    const lcp = Number(D.lcpS), good = Number(D.goodLcpS);
    const sbars = !speed ? "" : [`<tr class="you"><td>Your site on a phone</td><td class="bc">${bar(lcp, Math.max(lcp, good), "me")}</td><td class="r">${P("lcpS", D.lcpS, "seconds, main picture on a phone")} s</td></tr>`, `<tr><td>Google's good mark</td><td class="bc">${bar(good, Math.max(lcp, good))}</td><td class="r">${P("goodLcpS", D.goodLcpS, "seconds, Google's good mark")} s</td></tr>`].join("");
    cite(["sitemapType", "sitemapPages"], `${D.sitemapType}, ${D.sitemapPages} urls`, "your list of pages is a copy of the home page");
    cite("notFoundStatus", `status ${D.notFoundStatus}`, "a wrong address on your site does not say 'page not found'");
    const fixes = [
      ["Send every page with its words in it.", "Part of the site we draft: the first response carries the words of every page."],
      ["Give Google a list of your pages, and a real \"page not found\".", "Today the list is a copy of your home page, and a wrong address does not say \"page not found\". The site we draft has both."],
    ];
    return sheetPage(3, `${head("SEO \u00b7 Found on Google and Bing", h, lede)}
  ${SL ? `<div class="serps">${gHtml}${bHtml}</div>` : ""}
  <div class="first">
    ${SL ? `<p class="big1">${bigLine}</p>` : ""}
    <p class="sm1">Its words only appear after a program runs in a browser. Every one of the ${P("sitesRead", D.sitesRead.read, "rival sites that send words")} rival sites we read sends its words at once.</p>
  </div>
  <div${speed ? ' class="two cols2"' : ""}>
    <div><h3>Words in the first response</h3><table class="bars">${wbars}</table></div>
    ${speed ? `<div><h3>Seconds until your main picture shows</h3><table class="bars">${sbars}</table><p class="note">Measured with ${P("lcpStrategy", "PageSpeed Insights, on a phone", "source of the seconds until the main picture shows")}.</p></div>` : ""}
  </div>
  ${fixesOl(fixes)}`);
  })();

  // =============================================================== page 4: AI search
  page = numOf(4);
  const p4 = !inc[4] ? "" : (() => {
    const G = D.aiGrid, pr = D.profiles, pp = D.productPages;
    for (const [e, k, E] of [["chatgpt", "chat", "ChatGPT"], ["gemini", "gem", "Gemini"]]) { const nm = G.rows.filter((x) => x[e].named).length; if (nm !== D.ai[k].named || G.rows.length !== D.ai[k].questions) stop(`STOP: page 4, ${E}: the answers read (${nm} of ${G.rows.length}) differ from the summary of ai-answers.json (${D.ai[k].named} of ${D.ai[k].questions})`); }
    if (D.faq === null) stop("STOP: page 4, FAQ answers marked: the home page has no FAQ heading");
    if (pr && !(pr.inCard < pr.total)) stop("STOP: page 4, the fix Link your profiles: every profile is already linked");
    if (!D.aiInstead.length) stop("STOP: page 4, named instead: the run lists no business the assistants name instead");
    const chN = G.rows.filter((x) => x.chatgpt.named).length, geN = G.rows.filter((x) => x.gemini.named).length;
    const cell = (x, qi, e, E) => {
      if (x[e].named) return `<td><i class="dot on"></i><span class="nm2">names you</span></td>`;
      const ns = x[e].instead;
      if (!ns.length) stop(`STOP: page 4, "${x.question}" on ${E}: the answer does not name the business and no business is named instead`);
      const shown = ns.slice(0, 2).map((nm) => TX("textAi", nm, `business named instead, question ${qi + 1}, ${E}`, `question=${x.question}&engine=${e}].competitorsNamed[name=${nm}]`)).join(", ");
      const more = ns.length > 2 ? ` and ${P("aiGrid", ns.length - 2, `more businesses named, question ${qi + 1}, ${E}`)} more` : "";
      return `<td><i class="dot"></i><span class="nm2">${shown}${more}</span></td>`;
    };
    const rows = G.rows.map((x, qi) => `<tr><td class="qq">${TX("textAi", x.question, `question ${qi + 1}`, `question=${x.question}].question`)}${x.type === "brand" ? " <u>asks for you by name</u>" : ""}</td>${cell(x, qi, "chatgpt", "ChatGPT")}${cell(x, qi, "gemini", "Gemini")}</tr>`).join("");
    const insHtml = D.aiInstead.map((a) => `<tr><td>${TX("aiInstead", a.name, "business the assistants name instead most often", a.name)}</td><td class="r">${P("aiInstead", a.count, `answers naming ${a.name}`, `${a.name} ${a.count}`)}</td></tr>`).join("");
    const prodStat = `${P("productPages", pp.listed, `${w.products} with a page`)} of ${P("productPages", pp.of, w.products)}`;
    const faqStat = `${P("faq", D.faq.marked, "FAQ answers marked", "FAQPage")} of ${P("faq", D.faq.of, "FAQ answers", "headings")}`;
    const profStat = !pr ? "" : `${P("profiles", pr.inCard, "profiles linked", "sameAs")} of ${P("profiles", pr.total, "profiles", "rows (length)")}`;
    const h = `ChatGPT names you on ${P("ai", `${chN} of ${G.rows.length}`, "ChatGPT", "summary.engines[engine=chatgpt]")} questions. Gemini names you on ${P("ai", `${geN} of ${G.rows.length}`, "Gemini", "summary.engines[engine=gemini]")}, and Google's AI answers on ${P("googleAi", `${D.googleAi.named} of ${D.googleAi.total}`, "Google AI answers that name you")} pages.`;
    const fixes = !pr ? [] : [[`Link your ${P("profiles", pr.total, "profiles to link", "rows (length)")} ${noun(pr.total, "profile", "profiles")} in the company details your site gives Google.`, `Included in the site we draft. Today ${profStat} are linked.`]];
    return sheetPage(4, `${head("AI search \u00b7 GEO and AEO", h, `${P("aiGrid", G.rows.length, "questions asked")} questions a buyer would ask, put to ChatGPT and to Gemini. A filled dot means the answer names you; a ring means it names other businesses.`)}<p class="sm1" style="margin-bottom:13px">GEO: being named by AI assistants. AEO: a page built to be the answer.</p>
  <table class="grid"><tr><th>The question</th><th>ChatGPT</th><th>Gemini</th></tr>${rows}</table>
  <div class="two cols2 mt">
    <div><h3>Named instead, across ${P("ai", D.ai.answers, "answers from both assistants", "engine=chatgpt|gemini")} answers</h3><table class="bars">${insHtml}</table></div>
    <div><h3>Is a page built to be the answer?</h3><table class="bars"><tr><td>A page for each ${w.product}</td><td class="r state">${prodStat}</td></tr><tr><td>FAQ answers marked so Google can quote them</td><td class="r state">${faqStat}</td></tr>${pr ? `<tr><td>Profiles linked in the company details Google reads</td><td class="r state">${profStat}</td></tr>` : ""}</table><p class="note">Today the first response holds no words for an AI answer to use (page ${numOf(3)}).</p></div>
  </div>
  ${fixes.length ? fixesOl(fixes) : ""}`);
  })();

  // ---- helpers of pages 5 and 6
  const numberWord = (n) => { const W9 = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]; if (!(n >= 0 && n <= 10)) stop(`STOP: page ${page}, a count of ${n} has no word (zero to ten)`); return W9[n]; };
  const ordinal = ["first", "second", "third", "fourth", "fifth"];
  // one square per Maps spot (3 by 3): the state of each spot as the data layer's tile holds it
  const tile = (v, product, city) => {
    const cls = { "top three": "t3", listed: "tl", absent: "ta" };
    const cells = [];
    for (let r = 0; r < 3; r++) for (let cc = 0; cc < 3; cc++) cells.push(`<rect class="${cls[v.tile[r][cc]]}" x="${cc * 10 + 0.6}" y="${r * 10 + 0.6}" width="8.8" height="8.8"/>`);
    const t3 = v.counts["top three"], li = v.counts.listed, ab = v.counts.absent;
    return `<svg viewBox="0 0 30 30" width="24" height="24" role="img" aria-label="${esc(plain(product))}, ${esc(plain(city))}: ${t3} in the top three, ${li} listed lower, ${ab} not listed">${cells.join("")}</svg>`;
  };
  const keyHtml = `<div class="key"><svg viewBox="0 0 10 10" width="9" height="9"><rect class="t3" x=".6" y=".6" width="8.8" height="8.8"/></svg> Top three <svg viewBox="0 0 10 10" width="9" height="9"><rect class="tl" x=".6" y=".6" width="8.8" height="8.8"/></svg> Listed <svg viewBox="0 0 10 10" width="9" height="9"><rect class="ta" x=".6" y=".6" width="8.8" height="8.8"/></svg> Absent</div>`;

  // =============================================================== page 5: Maps and reputation
  page = numOf(5);
  const p5 = !inc[5] ? "" : (() => {
    const T = D.mapTiles, MS = D.mapShown, rr = D.rivalReviews, per = GRID ? T.per : 0, topP = D.topDemand;
    const away = GRID ? T.cities.slice(1) : [], bing = D.directories.find((r) => /bing/i.test(r.directory)), notListed = D.directories.filter((r) => r.status === "not listed");
    // page 2 has stopped the build already when there is no away city, the business is in the top three at every away spot, or the Bing directory is not listed
    if (GRID && (MS.clientAt < 0 || MS.clientAt > 4)) stop(`STOP: page 5, you are in this list: the business is not among the first five businesses Maps shows in its top three for "${MS.query}"`);
    const you = GRID ? MS.rows[MS.clientAt] : null;
    if (GRID && you.reviews !== D.rating.reviews) stop(`STOP: page 5, your reviews: the pack rows show ${you.reviews}, the profile shows ${D.rating.reviews}`);
    if (GRID && MS.points !== per) stop(`STOP: page 5, who Maps shows: ${MS.points} points for "${MS.query}", the tile has ${per}`);
    if (D.addresses.length < 2) stop("STOP: page 5, one business with several addresses: the run holds one address");
    if (!notListed.length || notListed.length > 10) stop(`STOP: page 5, the directories to claim: ${notListed.length} are not listed (1 to 10 are written out)`);
    if (notListed.length === 1) stop(`STOP: page 5, the fix says you are listed on none of those directories: exactly one directory is not listed (${notListed[0].name})`);
    if (rr && !(rr.more > 0)) stop("STOP: page 5, the fix asks for reviews: no business in Maps' top three shows more reviews than yours");
    const trs = !GRID ? "" : T.rows.map((r) => `<tr><td class="pl">${prod(r.key, r.product, "product, Maps tile row")}</td>${r.cells.map((c) => `<td class="tc">${tile(c, r.product, c.city)}<span>${P("mapTiles", `${c.counts["top three"]} of ${c.points}`, `${r.product}, ${c.city}: top three`, `query=${c.query}`)}</span></td>`).join("")}</tr>`).join("");
    const homeTop = GRID ? sum(`${home} spots in the top three`, T.rows.map((r) => [r.product, r.cells[0].counts["top three"], "mapTiles", `query=${r.cells[0].query}`])) : 0;
    const homeOf = GRID ? sum(`${home} spots read`, T.rows.map((r) => [r.product, r.cells[0].points, "mapTiles", `query=${r.cells[0].query}`])) : 0;
    const awayTop = GRID ? sum("away-city spots in the top three", T.rows.flatMap((r) => r.cells.slice(1).map((c) => [`${r.product}, ${c.city}`, c.counts["top three"], "mapTiles", `query=${c.query}`]))) : 0;
    const awayOf = GRID ? sum("away-city spots read", T.rows.flatMap((r) => r.cells.slice(1).map((c) => [`${r.product}, ${c.city}`, c.points, "mapTiles", `query=${c.query}`]))) : 0;
    const lrG = LRROWS.filter((s) => s.google.status === "ranked").length, lrB = LRROWS.filter((s) => s.bing.status === "ranked").length;
    const h = LRHAS ? `On Google you are listed for ${PC(`${lrG} of ${LRROWS.length}`, "local searches where Google lists you", "count of the searches below")} local searches, and on Bing for ${PC(`${lrB} of ${LRROWS.length}`, "local searches where Bing lists you", "count of the searches below")}.` : !GRID ? `Your business shows ${P("addresses", D.addresses.length, "addresses for one business, headline")} addresses online.` : `On Google Maps you are in the top three at ${PC(`${homeTop} of ${homeOf}`, `${home} spots in the top three`, "sum, see the rows of this page")} ${city(home, "city, Maps headline")} spots, and at ${PC(`${awayTop} of ${fmt(awayOf)}`, "away spots in the top three", "sum, see the rows of this page")} in ${andList(away.map((c) => city(c, "city, Maps headline away")))}.`;
    const tableRows = !GRID ? "" : MS.rows.slice(0, 5).map((r, ri) => {
      const meter = Array.from({ length: per }, (_, i) => `<i${i < r.inThree ? ' class="on"' : ""}></i>`).join("");
      const rev = r.reviews === null ? `<span class="q">no count shown</span>` : `${P("mapShown", r.reviews, `reviews, ${r.name}`)} reviews`;
      return `<tr${r.isTheClient ? ' class="you"' : ""}><td>${TX("textMaps", r.name, `business shown by Maps in its first three, ${ri + 1}`, `name=${r.name}]`)}${r.isTheClient ? " <u>you</u>" : ""}</td><td class="mt2">${meter}</td><td class="r">${P("mapShown", `${r.inThree} of ${per}`, `spots in the top three, ${r.name}`)}</td><td class="r rv">${rev}</td></tr>`;
    }).join("");
    const youLine = !GRID ? "" : `You are in this list: ${ordinal[MS.clientAt]} most often, at ${P("mapShown", `${you.inThree} of ${per}`, `your spots in the top three, ${topP.product}`)} spots, with ${P("mapShown", you.reviews, "your reviews")} reviews.`;
    const addrHtml = D.addresses.map((a) => `<div><span class="al">${andList(a.where.map((w2) => (D.directories.some((dd) => dd.name === w2) ? TX("textDirs", w2, "directory named beside an address", `printed as ${w2})`) : esc(plain(w2)))))}</span> <b>${P("addresses", a.address, `address shown, ${andList(a.where)}`, a.address)}</b></div>`).join("");
    cite("directories", String(notListed.length), "directories where you are not listed", "not listed");
    cite("directories", "Listed", "Bing Places: listed or not", `directory=${bing.directory}`);
    const rvLine = !rr ? "" : `${P("rivalReviews", rr.more, `businesses in Maps' top three around ${home} with more reviews`)} of the ${P("rivalReviews", rr.of, `businesses in Maps' top three around ${home}`)} businesses in Maps' top three around ${city(home, "city, review line")} show more reviews than your ${P("rivalReviews", rr.ours, "your reviews")}.`;
    const fixes = [
      ["Show one address everywhere.", "Tell us which one is right. The site we draft shows it."],
      [`Fill in your Google profile and claim ${andList(notListed.map((r) => TX("textDirs", r.name, "directory to claim, Maps fix", `printed as ${r.name})`)))}.`, `You are listed on Bing Places and on none of those ${numberWord(notListed.length)}.`],
      [`Ask every ${w.pastCustomer} for a review, and reply to each one.`, rvLine],
    ];
    return sheetPage(5, `${head("Local and reputation", h, GRID ? `Google Maps was read at ${P("mapTiles", per, "spots around each city", `query=${T.rows[0].cells[0].query}`)} spots around each city, for each ${w.product}. One square is one spot.` : "")}
  ${LRHAS ? lrTable("Your place in local searches") : ""}
  ${!GRID ? "" : `<div class="two cols2">
    <div><table class="maps"><tr><th></th>${T.cities.map((c) => `<th class="tc">${city(c, "city, Maps tile column")}</th>`).join("")}</tr>${trs}</table>${keyHtml}</div>
    <div>
      <h3 class="m0">${prod(topP.key, topP.product, "most searched product, Maps list")} in ${city(home, "city, Maps list")}: who Maps shows in its top three</h3>
      <table class="sbaT">${tableRows}</table>
      <p class="note">${youLine}</p>
    </div>
  </div>
  <p class="note">${esc(LATER_LABEL)}</p>`}
  <h3 class="mt">${P("addresses", D.addresses.length, "addresses for one business")} addresses for one business</h3>
  <div class="addr3">${addrHtml}</div>
  <p class="note">Check it: compare the address on your site with the one on Google Maps.</p>
  ${fixesOl(fixes)}`);
  })();

  // =============================================================== page 6: competitors
  page = numOf(6);
  const p6 = !inc[6] ? "" : (() => {
    const RV = D.rivals, local = RV.filter((r) => r.group === "local"), lnk = (r) => (r.links === null ? "none found" : r.links), LP = D.linkPlaces;
    // page 3 has stopped the build already when the home page sends words
    if (!client.rivalsLede) stop("STOP: page 6, the lede: the client file has no rivalsLede");
    if (local.length !== 2) stop(`STOP: page 6, the headline names two ${home} rivals: the client file marks ${local.length} rivals as group local`);
    if (local.some((r) => r.words === 0)) stop("STOP: page 6, the headline says your rivals send words and you send none: a local rival sends none");
    if (D.ads && (!D.ads.length || new Set(D.ads.map((a) => a.days)).size !== 1)) stop("STOP: page 6, Google's ad library line: no rival has an ad count with its window, or the windows differ");
    if (!(client.linkPlace && LP.metro > 0 && !D.ourLinks && LP.pursue > 0)) stop("STOP: page 6, the chambers fix: the client file names no linkPlace, it links to no rival, it links to you, or no place is worth asking");
    const pk = (r, kind) => (kind === "sites" ? `sites[domain=${r.domain}]` : `results[domain=${r.domain}]`);
    const h = `Your ${PC(numberWord(local.length), `${home} rivals`, "count of the rivals of group local")} ${city(home, "city, rivals headline")} rivals send ${P("rivals", local[0].words, "words, first local rival", pk(local[0], "sites"))} and ${P("rivals", local[1].words, "words, second local rival", pk(local[1], "sites"))} words and have ${P("rivals", local[0].links, "sites linking, first local rival", pk(local[0], "links"))} and ${P("rivals", local[1].links, "sites linking, second local rival", pk(local[1], "links"))} sites linking to them. You send ${P("wordsSent", D.wordsSent, "your words")}.`;
    const maxW = Math.max(...RV.map((r) => r.words));
    const youRow = `<tr class="you"><td>${TX("biz", NAME, "business name, comparison table", NAME)}<small>you</small></td><td class="bc">${bar(D.wordsSent, maxW, "me")}</td><td class="r">${P("wordsSent", D.wordsSent, "your words")}</td><td class="r">${P("sitemapPages", D.sitemapPages, "your pages in the sitemap")}</td><td class="r">${P("usLinks", D.usLinks === null ? "none found" : D.usLinks, "sites linking to you")}</td></tr>`;
    const rows = RV.map((r) => `<tr><td>${rname(r, "rival named, comparison table")}<small>${rt(r.type)}</small></td><td class="bc">${bar(r.words, maxW)}</td><td class="r">${P("rivals", r.words, `words, ${r.printName}`, pk(r, "sites"))}</td><td class="r">${P("rivals", r.sitemap, `pages, ${r.printName}`, pk(r, "sites"))}</td><td class="r">${P("rivals", lnk(r), `sites linking, ${r.printName}`, pk(r, "links"))}</td></tr>`).join("");
    const nameOf = (a) => { const r = RV.find((x) => x.domain === a.domain); return r ? r.printName : a.domain; };
    const nameHtml = (a) => { const r = RV.find((x) => x.domain === a.domain); return r ? rname(r, "rival named, ads line") : TX("ads", a.domain, "advertiser domain, ads line", `advertiser=${a.domain}&`); };
    const adPart = (a) => { const n = P("ads", a.count, `ads, ${nameOf(a)}`, `advertiser=${a.domain}`); return a.count === 0 ? `none for ${nameHtml(a)}` : `${n} ${a.count === 1 ? "ad" : "ads"} for ${nameHtml(a)}`; };
    const adLine = !D.ads ? "" : `Google's ad library shows ${andList(D.ads.map(adPart))} in the last ${P("ads", D.ads[0].days, "days of the ad library window", `advertiser=${D.ads[0].domain}`)} days.`;
    const fixes = [[`Join the ${city(home, "city, chambers fix")} chambers and ask for listings.`, `We found ${P("linkPlaces", LP.pursue, "places worth asking for a listing", "summary.PURSUE")} ${noun(LP.pursue, "place", "places")} worth asking, ${P("linkPlaces", LP.chambers, "of them chambers of commerce", "chamber-local")} of them chambers of commerce. ${rt(client.linkPlace)} links to ${P("linkPlaces", LP.metro, `rivals linked from ${client.linkPlace}`, "opportunities[")} of the businesses you compete with, and not to you. You and Omnikom ask together.`]];
    return sheetPage(6, `${head("Competitors", h, rt(client.rivalsLede))}
  <table class="comp"><tr><th>Business</th><th colspan="2">Words in the first response</th><th class="r">Pages in the list it gives Google</th><th class="r">Other sites pointing to it</th></tr>${youRow}${rows}</table>
  ${adLine ? `<p class="note">${adLine}</p>` : ""}
  ${fixesOl(fixes)}`);
  })();

  // =============================================================== page 7: the action plan
  page = numOf(7);
  const p7 = !inc[7] ? "" : (() => {
    const pr = D.profiles, T7 = D.topDemand, leadRead = D.formFields !== null, lcpSlow = has("lcpS") && has("goodLcpS") && Number(D.lcpS) > Number(D.goodLcpS);
    // the rows are data (plan.json); a rule decides whether a row is printed; a placeholder is filled from the data and drawn as a sheet row
    const RULES = {
      wordsSentIsZero: () => D.wordsSent === 0,
      profileLinkBroken: () => Boolean(pr) && pr.broken.length > 0,
      noAnalyticsTag: () => D.outsideOnlyFonts,
      leadPathRead: () => leadRead,
      topProductHasNoPage: () => has("topDemand") && has("productPages") && !T7.page,
      otherProductsHaveNoPage: () => has("demand") && has("productPages") && D.demand.slice(2).some((r) => !r.page),
      addressesDiffer: () => Boolean(D.addresses) && D.addresses.length > 1,
      mailProblem: () => D.mail !== null && (D.mail.spf !== 1 || D.mail.dmarcMissing || !D.mail.dkimFound),
      trustRead: () => D.licenceWords !== null,
      linkPlacesFound: () => Boolean(client.linkPlace) && Boolean(D.linkPlaces) && D.linkPlaces.metro > 0 && !D.ourLinks,
      phoneIsSlow: () => lcpSlow,
      profilesNotInCard: () => Boolean(pr) && pr.inCard < pr.total,
    };
    const PH = {
      wordsSent: () => P("wordsSent", D.wordsSent, "words from the home page"),
      brokenApply: (at) => andList(pr.broken.map((nm) => TX("profiles", nm, `profile named in the plan row, ${at}`, `"${nm.toLowerCase()}"`))),
      spfClause: () => (D.mail.spf > 1 ? ` (one sender record, not ${P("mail", D.mail.spf, "sender records found")})` : ""),
      takes: () => {
        if (D.takes === null) stop("STOP: page 7, the first step of the application matches a promise: the client file has no promisePattern or the home page holds none");
        return P("takes", D.takes, `${D.takes.replace(/\d+/, "N")}, on the home page`);
      },
      applicant: () => esc(w.applicant), application: () => esc(w.application), offers: () => esc(w.offers), applying: () => esc(w.applying), product: () => esc(w.product),
      home: (at) => city(home, `city, plan row, ${at}`), linkPlace: () => rt(client.linkPlace), topProduct: (at) => prod(T7.key, T7.lower, `most searched product, plan row, ${at}`), secondLower: (at) => prod(D.demand[1].key, D.demand[1].lower, `second most searched product, plan row, ${at}`),
      claimList: (at) => andList(D.directories.filter((r) => r.status === "not listed").map((r) => TX("textDirs", r.name, `directory to claim, plan row, ${at}`, `printed as ${r.name})`))),
      fieldsRange: () => {
        if (!D.formAsks.taxId || !D.formAsks.ssn || !(D.formFieldsOne < D.formFields)) stop("STOP: page 7, the application row names a tax ID, each owner's SSN and a range of fields: the form asks for less or has no optional part");
        return `${P("formFieldsOne", D.formFieldsOne, "fields, one owner")} to ${P("formFields", D.formFields, "fields, two owners")}`;
      },
      topShare: () => {
        if (!(T7.share > 50)) stop(`STOP: page 7, the row that says "the search most buyers type": ${T7.product} holds ${T7.share}% of the demand, 50% or less`);
        return P("topDemand", `${T7.share}%`, `share of demand, ${T7.product}`);
      },
      otherCount: () => P("demand", D.demand.slice(2).filter((r) => !r.page).length, `other ${w.product} pages`), // the products past the top two that have no page
      listedOrNone: () => { const k = D.demand.slice(2).filter((r) => r.page).length; return k === 0 ? "none" : P("demand", k, `${w.products} with a page past the top two`); }, // of those others, the ones a page is listed for
      addrCount: () => P("addresses", D.addresses.length, "addresses"),
      renewClause: () => (D.renewBy ? `; renew the domain before ${P("renewBy", D.renewBy, "domain expiry")}` : ""),
      linkMetro: () => P("linkPlaces", D.linkPlaces.metro, `rivals linked from ${client.linkPlace}`, "opportunities["),
      lcpS: () => P("lcpS", D.lcpS, "seconds on a phone"),
      goodLcpS: () => P("goodLcpS", D.goodLcpS, "seconds, Google's mark"),
      profilesTotal: () => {
        if (pr.inCard !== 0) stop("STOP: page 7, the profiles row says none is linked: some are");
        return `${P("profiles", pr.total, "profiles", "rows (length)")} ${noun(pr.total, "profile", "profiles")}`;
      },
    };
    for (const f of fixes) {
      if (!RULES[f.when]) stop(`STOP: plan.json row ${f.id} names the rule ${f.when}`);
      for (const t of [f.fix, f.gets]) for (const m of String(t).matchAll(/\{(\w+)\}/g)) if (!PH[m[1]]) stop(`STOP: plan.json row ${f.id} names {${m[1]}}`);
    }
    // a row whose words draw a value of a section left out is left out too (never a row with a hole)
    const PHNEED = { topProduct: ["topDemand"], topShare: ["topDemand"], secondLower: ["demand"], otherCount: ["demand", "productPages"], listedOrNone: ["demand", "productPages"], lcpS: ["lcpS"], goodLcpS: ["goodLcpS"] };
    const lacks = (f) => [...new Set([...`${f.fix} ${f.gets}`.matchAll(/\{(\w+)\}/g)].flatMap((m) => (PHNEED[m[1]] || []).filter((k) => !has(k))))];
    const live = fixes.filter((f) => { if (!RULES[f.when]()) return false; const l = lacks(f); if (l.length) { omitted.push({ section: `plan row ${f.id}`, reason: `left out: no data for ${l.join(", ")}` }); return false; } return true; }), memo = {};
    const ph = (k) => (k in memo ? memo[k] : (memo[k] = PH[k]()));
    const TEXTPH = new Set(["brokenApply", "home", "topProduct", "secondLower", "claimList"]); // a text drawn from a file: one sheet row for each place the plan prints it
    const fill = (t, at) => String(t).split(/(\{\w+\})/).map((s) => (/^\{\w+\}$/.test(s) ? (TEXTPH.has(s.slice(1, -1)) ? PH[s.slice(1, -1)](at) : ph(s.slice(1, -1))) : esc(s))).join("");
    for (const k of ["takes", "brokenApply", "spfClause"]) if (live.some((f) => `${f.fix} ${f.gets}`.includes(`{${k}}`))) { if (k === "brokenApply") cite("profiles", pr.broken.length, `profile links that open an error page (${pr.broken.join(", ")})`, "linksBroken"); else ph(k); } // drawn before the rows, in this order
    const topOnly = Boolean(has("demand") && D.demand[1] && D.demand[1].page); // the second product already has a page: the row says only "Build the {top} page."
    const R = live.map((f) => [f.id === "top-page" && topOnly ? BR("p7-build-top-only", { top: PH.topProduct(`row ${f.id} fix`) }) : fill(f.fix, `row ${f.id} fix`), fill(f.gets, `row ${f.id} gets`), f.who, f.see]);
    if (!R.length) stop("STOP: page 7, the plan: no fix holds for this run");
    PC(String(R.length), "number of fixes", "count of the plan rows printed");
    if (live.some((f) => f.when === "trustRead")) {
      if (D.licenceWords !== 0) stop("STOP: page 7, the licence row says your home page shows no license wording: it shows some");
      cite("licenceWords", D.licenceWords, "licence wording on the home page");
    }
    if (live.some((f) => f.when === "noAnalyticsTag")) cite("outsideOnlyFonts", "fonts only", "analytics host in the test visit");
    if (live.some((f) => f.when === "mailProblem")) cite("mail", `spf ${D.mail.spf}, dmarc ${D.mail.dmarcMissing ? "missing" : "found"}`, "domain's sender records, DMARC");
    const rowsHtml = R.map(([fx, gt, wh, se], i) => `<tr${i === 0 ? ' class="first"' : ""}><td>${i + 1}</td><td>${fx}</td><td>${gt}</td><td>${esc(wh)}</td><td class="see">${esc(se)}</td></tr>`).join("");
    const planHead = R.length === 1 ? BR("rb-one-fix", { n: PC("1", "fixes", "count of the plan rows printed"), buyer: esc(w.buyer), applies: esc(w.applies) }) : `${PC(String(R.length), "fixes", "count of the plan rows printed")} fixes, in the order that decides whether a ${esc(w.buyer)} finds you and ${esc(w.applies)}.`;
    return sheetPage(7, `${head("Action plan", planHead, R.length === 1 ? "" : "Start at the top. Each line says what you get.")}
  <table class="plan"><tr><th>#</th><th>Fix</th><th>What you get</th><th>Who</th><th>Told on</th></tr>${rowsHtml}</table>`);
  })();

  // =============================================================== page 8: how Omnikom works
  page = numOf(8);
  const p8 = !inc[8] ? "" : (() => {
    const v2 = Object.keys(D).filter((k) => k.startsWith("v2_")), steps = std.nextSteps, pp = D.productPages, sv8 = D.serp;
    for (const k of v2) if (!D[k]) stop(`STOP: page 8, what is in the draft: the product book rows of ${k.slice(3)} do not all read WORKS`);
    if (!Array.isArray(steps) || steps.length !== 4) stop("STOP: page 8, the four steps: how-we-work.json does not hold 4 steps");
    cite(v2, v2.flatMap((k) => JSON.parse(S[k][0].value)).join(" "), "product rows that read WORKS");
    steps.forEach((s, i) => add([page, `step ${i + 1} title`, s[1], "client-copy/how-we-work.json", `nextSteps[${i}]`, s[1], "(not dated)", "STANDARD COPY"]));
    const bullet = (t) => String(t).split(/(\{\w+\})/).map((s) => (s === "{n}" ? P("productPages", pp.of, `${w.products}`) : s === "{products}" ? esc(w.products) : esc(s))).join("");
    const stepHtml = steps.map((s, i) => `<li><span class="sn">${i + 1}</span><div><b>${esc(s[1])}</b><p>${esc(s[2])}</p>${i === 0 ? `<ul class="draft">${std.draftContains.filter((t) => pp || !t.includes("{n}")).map((t) => `<li>${bullet(t)}</li>`).join("")}</ul>` : ""}</div></li>`).join("");
    const nums = `<div class="rep">${sv8 ? `<div><b>${P("serp", `${D.serp.productWithUs} of ${D.serp.product}`, `${w.product} searches that show you`, "where the query is a product search")}</b><span>${esc(w.product)} searches that show your site</span></div>` : ""}${pp ? `<div><b>${P("productPages", `${pp.listed} of ${pp.of}`, `${w.products} with a page`)}</b><span>${esc(w.products)} with a page of their own</span></div>` : ""}<div><b>${P("wordsSent", `${D.wordsSent} words`, "words in the first response")}</b><span>in the first response your site sends</span></div></div>`;
    return sheetPage(8, `${head("How Omnikom works", `We draft your whole website, you look at it, it goes live, and for ${esc(steps[3][1])} we keep it in place and report the numbers.`, "")}
  <ol class="steps">${stepHtml}</ol>
  <p class="own"><b>Your leads are yours.</b> Export them to a spreadsheet at any time, and take a full copy of your data if you leave.</p>
  <h3>The numbers we report against, as they are today</h3>${nums}
  <div class="goahead"><div><p class="label">To go ahead</p><p class="big">${esc(std.goAhead)}</p></div><div><p class="note2">${esc(std.promise.replace("{outcome}", w.outcome))}</p></div></div>`);
  })();
  // @@PAGES
  const all = [p1, p2, p3, p4, p5, p6, p7, p8].filter(Boolean); // @@ALL
  page = all.length; PC(String(all.length), "page count in the footers", "number of sections built");
  const spaced = all.join("\n").replace(/>(?=<(?!\/?(?:i|svg|rect|br)\b))/g, ">\n"); // a space between neighbours, so no label runs into its number when read as text
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(NAME)}: SEO, AI search and local audit, ${esc(MONTH)}${draft ? " (draft)" : ""}</title>
<link href="${fontsUrl}" rel="stylesheet"><style>${CSS}</style></head><body>
${spaced.replace(/@@TOTAL@@/g, String(all.length))}
</body></html>
`;
  const tsv = [["page", "the text it stands in", "printed", "file", "where in the file", "value there", "measured", "kind"], ...sheet].map((r) => r.map((x) => String(x).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n") + "\n";
  return { html, tsv, pages: all.length, omitted };
}
