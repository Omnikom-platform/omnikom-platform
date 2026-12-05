export type Stage = 'not-found' | 'enrol' | 'code' | 'window' | 'tool';

/** Which staff screen a login sees. The database holds the real wall (staff, aal2, an open window); this only chooses the words, and a non-staff login learns nothing but "Not found". */
export function stage(i: { isStaff: boolean; level: string | null; hasVerified: boolean; windowOpen: boolean }): Stage {
  if (!i.isStaff) return 'not-found';
  if (i.level !== 'aal2') return i.hasVerified ? 'code' : 'enrol';
  return i.windowOpen ? 'tool' : 'window';
}
