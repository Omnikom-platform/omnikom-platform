// Google uule: w+CAIQICI + KEY[utf8ByteLength] + utf8-base64(canonicalName). Canonical must match Google's geotarget list.
const KEY = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function uuleFor(canonical) {
  const bytes = new TextEncoder().encode(canonical.trim());
  if (bytes.length > 63) throw new Error('uule: name too long for short form (' + bytes.length + ' bytes)');
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return 'w+CAIQICI' + KEY[bytes.length] + btoa(bin);
}
