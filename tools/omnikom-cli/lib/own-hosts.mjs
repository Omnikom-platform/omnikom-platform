// The ONE list of our own web addresses: only a site of one of these may be put on a preview address that others can open. Every other business is a stranger:
// a page that looks like theirs is never put on a public address, by nobody (HEAD 2026-12-23 3:36 AM). An address is added here only by HEAD's or the owner's word.
export const OWN_HOSTS = ['omnikom.io'];

export function isOwnHost(address, own = OWN_HOSTS) {
  let u; try { u = new URL(address); } catch { return false; }
  return /^https?:$/.test(u.protocol) && own.includes(u.hostname.toLowerCase().replace(/^www\./, ''));
}
