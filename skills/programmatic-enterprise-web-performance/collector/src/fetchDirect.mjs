import { gotScraping } from 'got-scraping';
import { ensureBridge } from './net.mjs';

export async function fetchDirect({ url, egress = 'us', timeout = 25000, headers = {} }) {
  let proxyUrl;
  if (egress === 'us') proxyUrl = await ensureBridge();   // ride the US tunnel via the dependency-free bridge
  else throw new Error('fetchDirect: only us egress is bridged — refusing ' + egress + ' (never leak the real IP)');
  const r = await gotScraping({
    url, proxyUrl, throwHttpErrors: false, timeout: { request: timeout }, headers,
    headerGeneratorOptions: { browsers: [{ name: 'chrome' }], devices: ['desktop'], operatingSystems: ['windows'], locales: ['en-US'] },
  });
  return { status: r.statusCode, body: r.body, bytes: r.body.length };
}
