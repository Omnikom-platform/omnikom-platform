import { chromium } from 'patchright';
import { openProfile } from './profiles.mjs';
import { usEgress } from './exits.mjs';
import { pickChannel, NO_BROWSER_LINE } from './browser-channel.mjs';

// Egress profiles. 'us' routes through the us-vantage SSH SOCKS tunnel and flips locale/timezone to match the IP.
export const EGRESS = {
  direct: { proxy: undefined, locale: 'en-US', timezoneId: undefined },
  us: usEgress('us'),
};

// WebRTC must not leak the true IP past the proxy — this is GoLogin's "WebRTC: based on IP".
const WEBRTC_FLAGS = [
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--webrtc-ip-handling-policy=disable_non_proxied_udp',
];

const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const resolveUs = usEgress;                      // the registry (exits.mjs) holds the ports: us=us1=1081 ... us5=1085

export async function launch({ profileId = 'default', egress = 'direct', headless = process.env.HEADLESS !== '0' ? true : false, webrtcLeak = false, device = 'desktop', channel = undefined } = {}) {
  const eg = EGRESS[egress] || resolveUs(egress) || EGRESS.direct;
  const args = [...(webrtcLeak ? [] : WEBRTC_FLAGS), '--disable-features=msImplicitSignin', '--no-first-run'];
  const mobile = device === 'mobile';
  const useChannel = channel || pickChannel();   // BROWSER-STAGE2: an installed Chrome, else Edge; never a download (COLLECT-FIT may name 'chrome')
  if (!useChannel) throw new Error(NO_BROWSER_LINE);
  const { ctx, profile } = await openProfile(profileId, egress, (dir) => chromium.launchPersistentContext(dir, {
    headless,
    channel: useChannel,   // 'chrome' for a reach read: the engine start page chrome://newtab/ is a Chrome page, the bundled Chromium aborts it (COLLECT-FIT)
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
