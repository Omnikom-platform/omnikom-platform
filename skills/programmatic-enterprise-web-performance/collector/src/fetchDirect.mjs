import { request, liveExits } from './transport.mjs';

// fetchDirect — the collector's HTTP (non-browser) fetch. A thin wrapper over the ONE transport
// (transport.request), which rides the US bridge and swaps onto another live exit on a bot-catch.
// Only us* lanes are bridged — any other egress is refused so the real IP never leaks.
export async function fetchDirect({ url, egress = 'us', timeout = 25000, headers = {} }) {
  if (!/^us\d*$/.test(egress)) throw new Error('fetchDirect: only us* egress is bridged — refusing ' + egress + ' (never leak the real IP)');
  const exits = egress === 'us' ? liveExits() : [egress];   // 'us' swaps across all live lanes; a named lane stays pinned
  const r = await request({ url, exits, timeout, headers });
  return { status: r.status, body: r.body, bytes: r.bytes ?? (r.body ? r.body.length : 0), exit: r.exit, swapped: !!r.swapped, caught: r.caught || null };
}
