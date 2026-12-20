import type { Transfer } from '../src/types.js';

// Addresses are lower-case so no EIP-55 checksum is involved.
export const ME = '0x1111111111111111111111111111111111111111';
export const FRIEND = '0x7a3f9c2e5b8d4a1f6c0e9b2d5a8f3c1e4b7d2a90';
// Same first 4 and last 4 hex characters as FRIEND: what a wallet shows as 0x7a3f…2a90.
export const POISON = '0x7a3f000000000000000000000000000000002a90';
export const EXCHANGE = '0x28c6c06298d514db089934071355e5743bf21d60';
export const USDT = '0xdac17f958d2ee523a2206206994597c13d831ec7';
export const FAKE_USDT = '0xdac1700000000000000000000000000000000ec7';
export const STRANGER = '0x9999999999999999999999999999999999999999';

const usdt = { address: USDT, symbol: 'USDT', decimals: 6 };

/**
 * A realistic EVM poisoning story:
 * 1. You pay FRIEND 500 USDT (you sign the transaction).
 * 2. An attacker calls USDT.transferFrom(you, POISON, 0): a zero-value transfer "from you" that you never signed.
 * 3. The attacker's fake USDT token emits a transfer of 500 "USDT" from POISON to you.
 */
export const evmHistory: Transfer[] = [
  // native tx you signed to call USDT.transfer
  { hash: '0xa1', from: ME, to: USDT, value: '0', timestamp: '2026-11-01T10:00:00Z' },
  { hash: '0xa1', from: ME, to: FRIEND, value: '500000000', token: usdt, timestamp: '2026-11-01T10:00:00Z' },
  // you received from an exchange
  { hash: '0xa2', from: EXCHANGE, to: ME, value: '2000000000', token: usdt, timestamp: '2026-10-01T09:00:00Z' },
  // the poisoning
  { hash: '0xb1', from: ME, to: POISON, value: '0', token: usdt, timestamp: '2026-11-01T10:03:00Z' },
  { hash: '0xb2', from: POISON, to: ME, value: '500000000', token: { address: FAKE_USDT, symbol: 'USDT', decimals: 6 }, timestamp: '2026-11-01T10:04:00Z' },
];
