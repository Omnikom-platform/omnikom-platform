// The pairing code of a staff factor: the first 8 hex of sha256 of the factor id. The dashboard's enrol screen
// (apps/dashboard/src/pages/staff/staff-mfa.ts pairCode) shows the same code after the enrol code is accepted; both tests pin one vector.
// It names no secret: the factor id is not the TOTP secret.
import { createHash } from 'node:crypto';

export const pairCode = factorId => createHash('sha256').update(String(factorId)).digest('hex').slice(0, 8);
