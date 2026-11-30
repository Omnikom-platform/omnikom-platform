// WG-1 (checklist PRF-006): the head of one built page has no render-blocking stylesheet, at most 14 KiB gzip of inline <style>, and a
// <noscript> fallback for any deferred sheet. ONE copy: the audit check (checks/prf-006.mjs) and the skill's writing-gate.mjs both read it.
import { gzipSync } from "node:zlib";

export const INLINE_CSS_MAX = 14 * 1024;
const kib = (n) => (n / 1024).toFixed(1) + " KiB";
const attrsOf = (s) => Object.fromEntries([...s.matchAll(/([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? ""]));

export function headOf(html) {
  const clean = html.replace(/<!--[\s\S]*?-->/g, "");
  const m = clean.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i);
  if (m) return m[1];
  const b = clean.search(/<body\b/i);
  return b >= 0 ? clean.slice(0, b) : clean;
}

export function wg1Page(html) {
  const head = headOf(html);
  const noscripts = [...head.matchAll(/<noscript\b[^>]*>([\s\S]*?)<\/noscript\s*>/gi)].map((m) => m[1]);
  const headNo = head.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript\s*>/gi, "");
  const bad = [], deferred = [], scripted = [];
  for (const m of headNo.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "").matchAll(/<link\b([^>]*)>/gi)) {
    const a = attrsOf(m[1]);
    const rel = String(a.rel || "").toLowerCase().split(/\s+/);
    if (rel.includes("preload") && String(a.as || "").toLowerCase() === "style") { deferred.push(a.href || "?"); continue; }
    if (!rel.includes("stylesheet")) continue;
    const media = String(a.media || "").trim().toLowerCase();
    if (media === "print") { deferred.push(a.href || "?"); if (a.onload === undefined) scripted.push(a.href || "?"); continue; }
    bad.push(`${a.href} blocks the first paint (<link rel="stylesheet"${media ? ` media="${media}"` : ""}> in <head>)`);
  }
  let inlineRaw = 0, inlineText = "";
  for (const m of head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
    inlineRaw += Buffer.byteLength(m[1]); inlineText += m[1];
    if (/@import\b/i.test(m[1])) bad.push("an inline <style> has @import (a blocking chain)");
  }
  const fallback = noscripts.some((n) => /<link\b[^>]*rel\s*=\s*["']?stylesheet/i.test(n));
  if (deferred.length && !fallback) bad.push(`${deferred.length} deferred stylesheet(s) but no <noscript><link rel="stylesheet"> fallback in <head>`);
  const inline = inlineText ? gzipSync(Buffer.from(inlineText)).length : 0;   // the budget is the compressed size, as it travels
  if (inline > INLINE_CSS_MAX) bad.push(`inline <style> in <head> is ${kib(inline)} gzip (${kib(inlineRaw)} raw; limit ${INLINE_CSS_MAX / 1024} KiB gzip)`);
  return { bad, inline, inlineRaw, deferred: deferred.length, scripted };
}
