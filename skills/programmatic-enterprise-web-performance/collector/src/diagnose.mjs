// Classify WHY a page blocked us, from the CDP main-response status + headers + title/body signatures.
// Returns { reason, guard, ipLevel } — ipLevel means a profile swap won't help, only a cleaner IP will.
export function classifyBlock({ status = 0, headers = {}, title = '', head = '' } = {}) {
  const h = {}; for (const k in headers) h[k.toLowerCase()] = String(headers[k] || '');
  const t = (title + ' ' + head).toLowerCase();
  const server = h['server'] || '';
  const has = (k) => k in h;

  if (/unusual traffic|/.test(t) && /google/.test(server + t) && (status === 429 || /sorry/.test(t)))
    return { reason: 'google-robot', guard: 'Google', ipLevel: true };
  if (has('x-datadome') || /datadome/.test(t) || h['set-cookie']?.includes('datadome'))
    return { reason: 'datadome', guard: 'DataDome', ipLevel: false };
  if (has('x-amz-cf-id') || /cloudfront/.test(server) || /request could not be satisfied/.test(t))
    return { reason: 'cloudfront-block', guard: 'CloudFront', ipLevel: true };
  if (/akamaighost/.test(server) || has('x-akamai-transformed') || (/access denied/.test(t) && /reference/.test(t)))
    return { reason: 'akamai-block', guard: 'Akamai', ipLevel: true };
  if (has('x-amzn-waf-action') || has('x-amzn-requestid') && /request blocked/.test(t))
    return { reason: 'aws-waf', guard: 'AWS WAF', ipLevel: false };
  if (has('cf-mitigated') || /just a moment|attention required|checking your browser/.test(t) || (/cloudflare/.test(server) && (status === 403 || status === 503)))
    return { reason: 'cloudflare-challenge', guard: 'Cloudflare', ipLevel: false };
  if (/cloudflare/.test(server) && status >= 400)
    return { reason: 'cloudflare-block', guard: 'Cloudflare', ipLevel: true };
  if (status >= 400) return { reason: 'http-' + status, guard: server || 'unknown', ipLevel: status === 403 };
  return { reason: 'unknown', guard: server || 'unknown', ipLevel: false };
}
