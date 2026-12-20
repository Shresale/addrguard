import { describe, expect, it } from 'vitest';
import { checkRecipient } from '../src/index.js';
import { EXCHANGE, FRIEND, ME, POISON, STRANGER, evmHistory } from './fixtures.js';

describe('checkRecipient offline', () => {
  it('only checks the format when nothing else is known', () => {
    const r = checkRecipient(FRIEND);
    expect(r.verdict).toBe('unknown');
    expect(r.summary).toMatch(/only the format/);
  });

  it('marks an exact trusted address as trusted', () => {
    expect(checkRecipient(FRIEND, { trusted: [FRIEND] }).verdict).toBe('trusted');
  });

  it('blocks a lookalike of a trusted address', () => {
    const r = checkRecipient(POISON, { trusted: [FRIEND, EXCHANGE] });
    expect(r.verdict).toBe('dangerous');
    expect(r.summary).toMatch(/^DO NOT SEND/);
    expect(r.lookalikes[0]).toMatchObject({ address: FRIEND, prefix: 4, suffix: 4, level: 'dangerous' });
    expect(r.findings[0]!.code).toBe('lookalike');
  });

  it('warns on a partial lookalike', () => {
    const partial = '0x7a3f1234567890123456789012345678901234aa';
    const r = checkRecipient(partial, { trusted: [FRIEND] });
    expect(r.verdict).toBe('suspicious');
    expect(r.findings[0]!.code).toBe('partial-lookalike');
  });

  it('calls an unrelated new address unknown', () => {
    const r = checkRecipient(STRANGER, { trusted: [FRIEND] });
    expect(r.verdict).toBe('unknown');
    expect(r.findings.map((f) => f.code)).toContain('never-sent-before');
  });

  it('rejects invalid addresses and bad checksums', () => {
    expect(checkRecipient('0x123').verdict).toBe('dangerous');
    const r = checkRecipient('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD');
    expect(r.verdict).toBe('dangerous');
    expect(r.findings[0]!.code).toBe('bad-checksum');
  });
});

describe('checkRecipient with wallet history', () => {
  it('learns real recipients from history', () => {
    const r = checkRecipient(FRIEND, { wallet: ME, history: evmHistory });
    expect(r.verdict).toBe('trusted');
    expect(r.findings.find((f) => f.code === 'trusted')!.message).toMatch(/1 time/);
  });

  it('catches the poisoner with all the evidence', () => {
    const r = checkRecipient(POISON, { wallet: ME, history: evmHistory });
    expect(r.verdict).toBe('dangerous');
    const codes = r.findings.map((f) => f.code);
    expect(codes).toContain('lookalike');
    expect(codes).toContain('zero-value-spoof');
    expect(codes).toContain('fake-token');
    expect(r.findings.find((f) => f.code === 'zero-value-spoof')!.evidence).toEqual(['0xb1']);
  });

  it('does not treat a spoofed "outgoing" transfer as a real payment', () => {
    // Without the poisoner lookalike, the spoof alone still raises the alarm.
    const r = checkRecipient(POISON, { wallet: ME, history: evmHistory.filter((t) => t.hash !== '0xa1') });
    expect(r.verdict).toBe('dangerous');
    expect(r.findings.map((f) => f.code)).toContain('zero-value-spoof');
  });

  it('flags a past payment to a lookalike made after paying the original', () => {
    const usdt = evmHistory[1]!.token!;
    const history = [
      ...evmHistory,
      // You signed a USDT transfer to the poisoner a day after paying your friend: the loss.
      { hash: '0xc1', from: ME, to: usdt.address, value: '0', timestamp: '2026-11-02T00:00:00Z' },
      { hash: '0xc1', from: ME, to: POISON, value: '500000000', token: usdt, timestamp: '2026-11-02T00:00:00Z' },
    ];
    const r = checkRecipient(POISON, { wallet: ME, history });
    expect(r.verdict).toBe('dangerous');
    const f = r.findings.find((x) => x.code === 'lookalike-of-past-recipient')!;
    expect(f.severity).toBe('danger');
    expect(f.relatedAddress).toBe(FRIEND);
  });

  it('uses dust as a warning sign', () => {
    const r = checkRecipient(STRANGER, {
      wallet: ME,
      history: [{ hash: '0xd1', from: STRANGER, to: ME, value: '10', token: { address: '0xdac17f958d2ee523a2206206994597c13d831ec7', symbol: 'USDT', decimals: 6 } }],
    });
    expect(r.verdict).toBe('suspicious');
    expect(r.findings[0]!.code).toBe('dust-incoming');
  });
});
