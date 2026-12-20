import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/** Return the EIP-55 mixed-case checksum form of an EVM address. */
export function toChecksumAddress(address: string): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error(`Not an EVM address: ${address}`);
  const lower = address.slice(2).toLowerCase();
  const hash = bytesToHex(keccak_256(utf8ToBytes(lower)));
  let out = '0x';
  for (let i = 0; i < 40; i++) {
    const c = lower[i]!;
    out += parseInt(hash[i]!, 16) >= 8 ? c.toUpperCase() : c;
  }
  return out;
}

/**
 * `valid`: mixed case and the checksum matches.
 * `invalid`: mixed case but the checksum does not match (a typo or a tampered address).
 * `none`: all lower or all upper case, so there is no checksum to verify.
 */
export type ChecksumStatus = 'valid' | 'invalid' | 'none';

export function checksumStatus(address: string): ChecksumStatus {
  const body = address.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return 'none';
  return toChecksumAddress(address) === address ? 'valid' : 'invalid';
}
