import type { AddressFamily } from './types.js';

const EVM_RE = /^0x[0-9a-fA-F]{40}$/;
const TRON_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const BECH32_RE = /^(bc1|tb1)[02-9ac-hj-np-z]{8,87}$/i;
const BTC_BASE58_RE = /^[13mn2][1-9A-HJ-NP-Za-km-z]{25,34}$/;
const SOLANA_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Detect which address format a string is. Returns `null` when it matches none.
 * Pass `hint` when you already know the chain: base58 Bitcoin and Solana addresses can overlap.
 */
export function detectFamily(address: string, hint?: AddressFamily): AddressFamily | null {
  const a = address.trim();
  if (hint) return isValidFor(a, hint) ? hint : null;
  if (EVM_RE.test(a)) return 'evm';
  if (TRON_RE.test(a)) return 'tron';
  if (BECH32_RE.test(a)) return 'bitcoin';
  if (BTC_BASE58_RE.test(a) && a.length <= 35) return 'bitcoin';
  if (SOLANA_RE.test(a)) return 'solana';
  return null;
}

function isValidFor(a: string, family: AddressFamily): boolean {
  switch (family) {
    case 'evm':
      return EVM_RE.test(a);
    case 'tron':
      return TRON_RE.test(a);
    case 'bitcoin':
      return BECH32_RE.test(a) || BTC_BASE58_RE.test(a);
    case 'solana':
      return SOLANA_RE.test(a);
  }
}

/** Whether two addresses of this family are compared case-insensitively. */
export function isCaseInsensitive(address: string, family: AddressFamily): boolean {
  return family === 'evm' || (family === 'bitcoin' && BECH32_RE.test(address));
}

/** Canonical form used for equality: lower-case for hex and bech32, unchanged for base58. */
export function normalize(address: string, family?: AddressFamily | null): string {
  const a = address.trim();
  const f = family ?? detectFamily(a);
  if (!f) return a;
  return isCaseInsensitive(a, f) ? a.toLowerCase() : a;
}

/**
 * The part of the address an attacker has to imitate: everything after the fixed
 * prefix that every address of that format shares (`0x`, `T`, `bc1q`, ...).
 */
export function comparableBody(address: string, family: AddressFamily): string {
  const a = normalize(address, family);
  switch (family) {
    case 'evm':
      return a.slice(2);
    case 'tron':
      return a.slice(1);
    case 'bitcoin':
      if (BECH32_RE.test(a)) return a.slice(4); // hrp + separator + witness version, e.g. "bc1q"
      return a.slice(1);
    case 'solana':
      return a;
  }
}

/** Number of distinct characters per position, used to estimate the odds of a chance match. */
export function alphabetSize(address: string, family: AddressFamily): number {
  if (family === 'evm') return 16;
  if (family === 'bitcoin' && BECH32_RE.test(address)) return 32;
  return 58;
}

/** True when both strings are the same address (respecting case rules for the format). */
export function sameAddress(a: string, b: string): boolean {
  const fa = detectFamily(a);
  const fb = detectFamily(b);
  if (!fa || fa !== fb) return a.trim() === b.trim();
  return normalize(a, fa) === normalize(b, fb);
}

/** Short form most wallets show, e.g. `0x1234…abcd`. */
export function shorten(address: string, start = 6, end = 4): string {
  return address.length <= start + end + 1 ? address : `${address.slice(0, start)}…${address.slice(-end)}`;
}
