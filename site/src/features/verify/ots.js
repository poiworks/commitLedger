/**
 * ots.js – read an OpenTimestamps proof (.ots) without any network.
 *
 * File layout:
 *   MAGIC (31 bytes)  version (varuint = 1)  0x08 (SHA-256)  digest (32 bytes)  <timestamp tree>
 *
 * The tree is a series of operations (append, prepend, sha256 …) applied to
 * the digest, with forks (0xff) and attestations (0x00) at the leaves:
 *   pending  "a calendar promises to put this in Bitcoin" (+ the calendar URL)
 *   bitcoin  "this is in Bitcoin block N"
 *
 * parseOts(bytes) → { digest: hex, attestations: [{ kind, url?, height? }] }
 *
 * We read the structure and list the attestations. Checking a Bitcoin
 * attestation against the real block needs the block header (network) – that's
 * a later step; opentimestamps.org does it today.
 */
import { toHex } from '../../core/hex.js';

const MAGIC = new Uint8Array([
  0x00, 0x4f, 0x70, 0x65, 0x6e, 0x54, 0x69, 0x6d, 0x65, 0x73, 0x74, 0x61, 0x6d, 0x70, 0x73, 0x00,
  0x00, 0x50, 0x72, 0x6f, 0x6f, 0x66, 0x00, 0xbf, 0x89, 0xe2, 0xe8, 0x84, 0xe8, 0x92, 0x94,
]);

const ATTESTATIONS = {
  '83dfe30d2ef90c8e': 'pending',
  '0588960d73d71901': 'bitcoin',
  '06869a0d73d71b45': 'litecoin',
  '30fe8087b5c7ead7': 'ethereum',
};

const UNARY = new Set([0x02, 0x03, 0x08, 0x67, 0xf2, 0xf3]);   // sha1, ripemd160, sha256, keccak256, reverse, hexlify
const BINARY = new Set([0xf0, 0xf1]);                           // append, prepend (+ an argument)

class Reader {
  constructor(bytes) {
    this.b = bytes;
    this.i = 0;
  }
  byte() {
    if (this.i >= this.b.length) throw new Error('The .ots file ends too early.');
    return this.b[this.i++];
  }
  bytes(n) {
    if (this.i + n > this.b.length) throw new Error('The .ots file ends too early.');
    const out = this.b.subarray(this.i, this.i + n);
    this.i += n;
    return out;
  }
  varuint() {
    let value = 0, shift = 0, b;
    do {
      b = this.byte();
      value += (b & 0x7f) * 2 ** shift;
      shift += 7;
    } while (b & 0x80);
    return value;
  }
  varbytes() {
    return this.bytes(this.varuint());
  }
}

function readAttestation(r) {
  const tag = toHex(r.bytes(8));
  const payload = new Reader(r.varbytes());
  const kind = ATTESTATIONS[tag] || 'unknown';
  if (kind === 'pending') return { kind, url: new TextDecoder().decode(payload.varbytes()) };
  if (kind === 'bitcoin' || kind === 'litecoin') return { kind, height: payload.varuint() };
  return { kind, tag };
}

function readTimestamp(r, out, depth = 0) {
  if (depth > 256) throw new Error('The .ots file is nested too deeply.');
  const one = (tag) => {
    if (tag === 0x00) out.push(readAttestation(r));
    else if (UNARY.has(tag)) readTimestamp(r, out, depth + 1);
    else if (BINARY.has(tag)) { r.varbytes(); readTimestamp(r, out, depth + 1); }
    else throw new Error(`Unknown operation 0x${tag.toString(16)} in the .ots file.`);
  };
  let tag = r.byte();
  while (tag === 0xff) {
    one(r.byte());
    tag = r.byte();
  }
  one(tag);
}

export function parseOts(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const r = new Reader(bytes);
  const magic = r.bytes(MAGIC.length);
  if (!magic.every((b, i) => b === MAGIC[i])) throw new Error('Not an OpenTimestamps file.');
  const version = r.varuint();
  if (version !== 1) throw new Error(`Unsupported .ots version ${version}.`);
  if (r.byte() !== 0x08) throw new Error('This .ots file is not for a SHA-256 digest.');
  const digest = toHex(r.bytes(32));
  const attestations = [];
  readTimestamp(r, attestations);
  return { digest, attestations };
}
