import { describe, expect, it, vi } from 'vitest';
import { AlreadyEnrolled, enrolAfter, startEnrol, submitCode, verifiedFactorId, type Mfa } from './staff-mfa';

const SEED = 'fake seed for the test only';
const QR = 'data:image/svg+xml;utf8,<svg>TEST-QR</svg>';
const WRONG = { status: 400, code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' };

/** a fake supabase.auth.mfa; the secret is in the enroll answer, as the real one gives it */
function fake(opts: { verified?: boolean; stale?: boolean; goodCode?: string } = {}) {
  const calls: string[] = [];
  const mfa: Mfa = {
    async listFactors() {
      calls.push('listFactors');
      const all = [
        ...(opts.verified ? [{ id: 'f-verified', factor_type: 'totp', status: 'verified' }] : []),
        ...(opts.stale ? [{ id: 'f-stale', factor_type: 'totp', status: 'unverified' }] : []),
      ];
      return { data: { totp: all.filter(f => f.status === 'verified').map(f => ({ id: f.id })), all }, error: null };
    },
    async enroll() { calls.push('enroll'); return { data: { id: 'f-new', totp: { qr_code: QR, secret: SEED } } as never, error: null }; },
    async challenge({ factorId }) { calls.push('challenge ' + factorId); return { data: { id: 'ch-1' }, error: null }; },
    async verify({ code }) { calls.push('verify ' + code); return code === (opts.goodCode ?? '123456') ? { data: {}, error: null } : { data: null, error: WRONG }; },
    async unenroll({ factorId }) { calls.push('unenroll ' + factorId); return { data: {}, error: null }; },
  };
  return { mfa, calls };
}

describe('Enrol: the first-time screen of a staff login with no verified factor', () => {
  it('a login with no factor gets one QR, once', async () => {
    const { mfa, calls } = fake();
    const e = await startEnrol(mfa);
    expect(e).toEqual({ factorId: 'f-new', qr: QR });
    expect(calls.filter(c => c === 'enroll')).toHaveLength(1);
  });
  it('a verified-factor login never gets enroll(): it is refused and enroll is never called', async () => {
    const { mfa, calls } = fake({ verified: true });
    await expect(startEnrol(mfa)).rejects.toBeInstanceOf(AlreadyEnrolled);
    expect(calls).not.toContain('enroll');
  });
  it('an abandoned unverified factor is removed first, the verified one never is', async () => {
    const { mfa, calls } = fake({ stale: true });
    await startEnrol(mfa);
    expect(calls).toContain('unenroll f-stale');
    expect(calls.indexOf('unenroll f-stale')).toBeLessThan(calls.indexOf('enroll'));
  });
  it('a wrong code is refused', async () => {
    const { mfa } = fake();
    expect(await submitCode(mfa, 'f-new', '000000')).toBe('wrong');
  });
  it('a right code is accepted (the session is then aal2)', async () => {
    const { mfa, calls } = fake();
    expect(await submitCode(mfa, 'f-new', '123456')).toBe('ok');
    expect(calls).toEqual(['challenge f-new', 'verify 123456']);
  });
  it('an error that is not a wrong code is thrown, never read as a wrong code', async () => {
    const { mfa } = fake();
    mfa.challenge = async () => ({ data: null, error: { status: 500, message: 'down' } });
    await expect(submitCode(mfa, 'f-new', '123456')).rejects.toBeTruthy();
  });
  it('the code prompt of a login with a verified factor finds that factor', async () => {
    expect(await verifiedFactorId(fake({ verified: true }).mfa)).toBe('f-verified');
    expect(await verifiedFactorId(fake().mfa)).toBeNull();
  });
  it('the secret is never logged: console spied through the whole flow, output grepped, and the QR is gone after aal2', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(k => vi.spyOn(console, k).mockImplementation(() => {}));
    try {
      const { mfa } = fake();
      const e = await startEnrol(mfa);
      let s = { factorId: e.factorId, qr: e.qr as string | null, wrong: false };
      s = enrolAfter(s, await submitCode(mfa, e.factorId, '000000'));
      expect(s.qr).toBe(QR);   // a wrong code keeps the QR so the person can try again
      expect(s.wrong).toBe(true);
      s = enrolAfter(s, await submitCode(mfa, e.factorId, '123456'));
      expect(s.qr).toBeNull();
      expect(JSON.stringify(s)).not.toContain('TEST-QR');
      expect(JSON.stringify(s)).not.toContain(SEED);
      const out = spies.flatMap(sp => sp.mock.calls).map(a => a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')).join('\n');
      expect(out).not.toContain(SEED);
      expect(out).not.toContain('TEST-QR');
    } finally { spies.forEach(sp => sp.mockRestore()); }
  });
});
