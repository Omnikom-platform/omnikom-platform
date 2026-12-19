// the licence text of an open photo: the creativecommons.org deed of "CC BY-SA 4.0", "CC BY 4.0", "CC0"; Public domain has none.
export const licenceUrl = (l) => { const m = /^CC (BY(?:-SA)?) ([0-9]\.[0-9])$/.exec(l || ''); if (m) return `https://creativecommons.org/licenses/${m[1].toLowerCase()}/${m[2]}/`; return l === 'CC0' ? 'https://creativecommons.org/publicdomain/zero/1.0/' : ''; };
// CC BY and CC BY-SA: grading and cropping is a change, and the licence asks that the credit says so
export const needsModified = (l) => /^CC BY/.test(l || '');
