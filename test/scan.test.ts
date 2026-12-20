import { describe, expect, it } from 'vitest';
import { scanWallet, type Transfer } from '../src/index.js';
import { FAKE_USDT, FRIEND, ME, POISON, USDT, evmHistory } from './fixtures.js';

describe('scanWallet', () => {
  it('finds the planted lookalike and the fake token', () => {
    const r = scanWallet(ME, evmHistory);
    expect(r.pastRecipients).toBe(1);
    expect(r.attempts).toHaveLength(1);
    expect(r.attempts[0]).toMatchObject({ poisoner: POISON, imitates: FRIEND, youSentToIt: false, level: 'dangerous' });
    expect(new Set(r.attempts[0]!.evidence.map((e) => e.kind))).toEqual(new Set(['zero-value-spoof', 'fake-token']));
    expect(r.fakeTokens).toEqual([{ contract: FAKE_USDT, symbol: 'USDT', imitates: USDT }]);
    expect(r.summary).toMatch(/No funds were sent/);
  });

  it('reports a loss when funds went to the lookalike', () => {
    const history: Transfer[] = [
      ...evmHistory,
      { hash: '0xe1', from: ME, to: USDT, value: '0', timestamp: '2026-11-05T00:00:00Z' },
      { hash: '0xe1', from: ME, to: POISON, value: '700000000', token: { address: USDT, symbol: 'USDT', decimals: 6 }, timestamp: '2026-11-05T00:00:00Z' },
    ];
    const r = scanWallet(ME, history);
    expect(r.attempts[0]).toMatchObject({ poisoner: POISON, youSentToIt: true });
    expect(r.summary).toMatch(/already sent funds/);
  });

  it('works on Tron without signer info', () => {
    const me = 'TJmmqjb1DK9TTZbQXzRQ2AuA94z4gKAPFh';
    const friend = 'TQrY8tryqsYVCYS3MFbtffiPp2ccyn4STm';
    const poison = 'TQrY8' + 'abcdefghijkmnopqrstuvwx' + 'bn4STm';
    const real = { address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', symbol: 'USDT', decimals: 6 };
    const history: Transfer[] = [
      { hash: 't1', from: me, to: friend, value: '100000000', token: real, timestamp: '2026-12-01T00:00:00Z' },
      { hash: 't2', from: poison, to: me, value: '1', token: real, timestamp: '2026-12-01T00:05:00Z' },
    ];
    expect(poison).toHaveLength(34);
    const r = scanWallet(me, history);
    expect(r.attempts).toHaveLength(1);
    expect(r.attempts[0]).toMatchObject({ poisoner: poison, imitates: friend });
    expect(r.attempts[0]!.evidence[0]!.kind).toBe('dust-incoming');
  });

  it('stays quiet on a clean wallet', () => {
    const r = scanWallet(ME, evmHistory.slice(0, 3));
    expect(r.attempts).toEqual([]);
    expect(r.summary).toMatch(/No poisoning attempts/);
  });
});
