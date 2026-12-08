// lib-next-step.mjs: the beta's rule for channels (NEXT-STEP-MEASURED, owner 2026-12-08 05:25).
// The core work of the beta is the website. Maps and the other channels are shown as a measurement only, with LATER_LABEL beside them,
// and never as the next step. A next channel opens only when a measurement says the website cannot be improved further outside the
// monthly loop (docs/product/1-product.md, row NEXT-STEP-MEASURED).
export const MONTHLY_LOOP = "Each month we read these numbers again, improve your pages, and measure what changed.";
export const LATER_LABEL = "Later; opens by the rule: a next channel opens only when the website cannot be improved further outside the monthly loop.";
// the words that name a channel (Maps, the map pack, the local top 3, other channels)
export const CHANNEL_WORDS = /google maps|maps\b|map pack|local pack|local top|top 3|top three|google business|business profile|social media|paid ads/i;
// true when a text names a channel and does not carry the later label (a channel shown as current or next work)
export const channelAsNext = (text) => CHANNEL_WORDS.test(String(text)) && !String(text).includes(LATER_LABEL.replace(/&/g, "&amp;"));
