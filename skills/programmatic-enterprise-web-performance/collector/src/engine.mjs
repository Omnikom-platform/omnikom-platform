import { chromium } from 'patchright';
import { openProfile } from './profiles.mjs';
import { pickChannel, NO_BROWSER_LINE } from './browser-channel.mjs';

// Egress profiles. 'us' routes through the us-vantage SSH SOCKS tunnel and flips locale/timezone to match the IP.
export const EGRESS = {
  direct: { proxy: undefined, locale: 'en-US', timezoneId: undefined },
  us: { proxy: { server: 'socks5://127.0.0.1:1081' }, locale: 'en-US', timezoneId: 'America/Chicago' },
};

// WebRTC must not leak the true IP past the proxy — this is GoLogin's "WebRTC: based on IP".
const WEBRTC_FLAGS = [
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--webrtc-ip-handling-policy=disable_non_proxied_udp',
];

const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

function resolveUs(name) {
  const m = /^us(\d+)?$/.exec(name);
  if (!m) return null;
  const n = m[1] ? +m[1] : 1;                    // us=us1=1081, us2=1082 ...
  return { proxy: { server: 'socks5://127.0.0.1:' + (1080 + n) }, locale: 'en-US', timezoneId: 'America/Chicago' };
}

export async function launch({ profileId = 'default', egress = 'direct', headless = process.env.HEADLESS !== '0' ? true : false, webrtcLeak = false, device = 'desktop' } = {}) {
  const eg = EGRESS[egress] || resolveUs(egress) || EGRESS.direct;
  const args = [...(webrtcLeak ? [] : WEBRTC_FLAGS), '--disable-features=msImplicitSignin', '--no-first-run'];
  const mobile = device === 'mobile';
  const channel = pickChannel();                 // an installed Chrome, else Edge; never a download
  if (!channel) throw new Error(NO_BROWSER_LINE);
  const { ctx, profile } = await openProfile(profileId, egress, (dir) => chromium.launchPersistentContext(dir, {
    channel,
    headless,
    proxy: eg.proxy,
    locale: eg.locale,
    timezoneId: eg.timezoneId,
    viewport: mobile ? { width: 393, height: 852 } : { width: 1366, height: 850 },
    deviceScaleFactor: mobile ? 3 : 1,
    isMobile: mobile,
    hasTouch: mobile,
    userAgent: mobile ? MOBILE_UA : undefined,     // Google keys mobile SERP off the UA; viewport+touch keep it coherent
    args,
    ignoreDefaultArgs: ['--enable-automation'],
  }));
  return { ctx, profile, egress, device };
}
