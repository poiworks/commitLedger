/** sha256.js – SHA-256 with the browser's built-in WebCrypto (also works in Node 20+). */
const encoder = new TextEncoder();

/** SHA-256 of bytes (Uint8Array) or a string (UTF-8). Returns a Uint8Array(32). */
export async function sha256(data) {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
}

/** SHA-256 of two 32-byte hashes joined: a Merkle node. */
export function sha256Pair(left, right) {
  const both = new Uint8Array(left.length + right.length);
  both.set(left, 0);
  both.set(right, left.length);
  return sha256(both);
}
