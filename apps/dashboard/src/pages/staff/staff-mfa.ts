// The staff second factor, on the browser's own auth client (supabase.auth.mfa) passed in, so a test can fake it. A person's factor lives on that person's phone:
// nothing here writes the secret anywhere (no console, no storage); the QR comes from enroll() and is held in the screen's state only until the code is accepted.
import { t } from '../../plan';

type Err = { status?: number; code?: string; message?: string } | null;
export type Mfa = {
  listFactors(): Promise<{ data: { totp: { id: string }[]; all: { id: string; factor_type: string; status: string }[] } | null; error: Err }>;
  enroll(a: { factorType: 'totp'; friendlyName?: string }): Promise<{ data: { id: string; totp: { qr_code: string } } | null; error: Err }>;
  challenge(a: { factorId: string }): Promise<{ data: { id: string } | null; error: Err }>;
  verify(a: { factorId: string; challengeId: string; code: string }): Promise<{ data: unknown; error: Err }>;
  unenroll(a: { factorId: string }): Promise<{ data: unknown; error: Err }>;
};
export type Enrolled = { factorId: string; qr: string };
export class AlreadyEnrolled extends Error {}
export type EnrolState = { factorId: string; qr: string | null; wrong: boolean };

const FACTOR_NAME = t('DP-1.7-09', 'Omnikom staff');   // the name the authenticator app shows
const isWrongCode = (e: NonNullable<Err>) => e.code === 'mfa_verification_failed' || e.status === 400;

/** The first-time enrol: a login that already has a verified factor is refused here and enroll() is never called (the server refuses it too). An abandoned unverified factor is removed first. */
export async function startEnrol(mfa: Mfa): Promise<Enrolled> {
  const l = await mfa.listFactors();
  if (l.error || !l.data) throw l.error ?? new Error('listFactors');
  if (l.data.totp.length > 0) throw new AlreadyEnrolled();
  for (const f of l.data.all) {
    if (f.factor_type === 'totp' && f.status === 'unverified') await mfa.unenroll({ factorId: f.id });
  }
  const e = await mfa.enroll({ factorType: 'totp', friendlyName: FACTOR_NAME });
  if (e.error || !e.data) throw e.error ?? new Error('enroll');
  return { factorId: e.data.id, qr: e.data.totp.qr_code };
}

/** One code against one factor: 'ok' means the session is now aal2; 'wrong' only for the auth service's own wrong-code answer, any other failure is thrown. */
export async function submitCode(mfa: Mfa, factorId: string, code: string): Promise<'ok' | 'wrong'> {
  const ch = await mfa.challenge({ factorId });
  if (ch.error || !ch.data) throw ch.error ?? new Error('challenge');
  const v = await mfa.verify({ factorId, challengeId: ch.data.id, code });
  if (v.error) { if (isWrongCode(v.error)) return 'wrong'; throw v.error; }
  return 'ok';
}

/** The id of the login's verified authenticator factor, or null when it has none (then it enrols). */
export async function verifiedFactorId(mfa: Mfa): Promise<string | null> {
  const l = await mfa.listFactors();
  if (l.error || !l.data) throw l.error ?? new Error('listFactors');
  return l.data.totp[0]?.id ?? null;
}

/** The pairing code of a new staff factor: the first 8 hex of sha256 of the factor id. The head's CLI (tools/omnikom-cli/lib/pair.mjs) computes the same; both tests pin one vector. It names no secret: the factor id is not the TOTP secret. */
export async function pairCode(factorId: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(factorId)));
  return Array.from(d.slice(0, 4), b => b.toString(16).padStart(2, '0')).join('');
}

/** The code to show after a code attempt: only once the code is accepted, never on a wrong one. */
export const pairingAfter = async (factorId: string, r: 'ok' | 'wrong'): Promise<string | null> => (r === 'ok' ? pairCode(factorId) : null);

/** After a code: the QR stays for another try on a wrong code and is gone once the code is accepted. */
export const enrolAfter = (s: EnrolState, r: 'ok' | 'wrong'): EnrolState => (r === 'ok' ? { ...s, qr: null, wrong: false } : { ...s, wrong: true });
