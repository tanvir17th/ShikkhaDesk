/** 14 unambiguous characters from the browser's CSPRNG (rejection-sampled, no modulo bias). */
export function generatePassword() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let out = "";
  while (out.length < 14) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 224 && out.length < 14) out += abc[b % abc.length];
  return out;
}
