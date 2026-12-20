import { describe, expect, it } from 'vitest';
import { fetchEvmHistory, fetchHistory, fetchTronHistory, resolveChainId, type FetchLike } from '../src/index.js';

function mockFetch(pages: Record<string, unknown>): FetchLike & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (url: string) => {
    calls.push(url);
    const key = Object.keys(pages).find((k) => url.includes(k));
    if (!key) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => pages[key] };
  }) as FetchLike & { calls: string[] };
  fn.calls = calls;
  return fn;
}

const W = '0x1111111111111111111111111111111111111111';

describe('Blockscout provider', () => {
  it('reads token transfers and native transactions with pagination', async () => {
    const f = mockFetch({
      'token-transfers?type=ERC-20&block_number=5': {
        items: [
          {
            transaction_hash: '0xt2',
            from: { hash: '0x2222222222222222222222222222222222222222' },
            to: { hash: W },
            total: { value: '5', decimals: '6' },
            token: { address_hash: '0xdac17f958d2ee523a2206206994597c13d831ec7', symbol: 'USDT', decimals: '6' },
            timestamp: '2026-01-02T00:00:00Z',
          },
        ],
        next_page_params: null,
      },
      'token-transfers?type=ERC-20': {
        items: [
          {
            transaction_hash: '0xt1',
            from: { hash: W },
            to: { hash: '0x3333333333333333333333333333333333333333' },
            total: { value: '1000000', decimals: '6' },
            token: { address_hash: '0xdac17f958d2ee523a2206206994597c13d831ec7', symbol: 'USDT', decimals: '6' },
            timestamp: '2026-01-01T00:00:00Z',
          },
        ],
        next_page_params: { block_number: 5, index: 0 },
      },
      '/transactions': {
        items: [
          { hash: '0xt1', from: { hash: W }, to: { hash: '0xdac17f958d2ee523a2206206994597c13d831ec7' }, value: '0', timestamp: '2026-01-01T00:00:00Z' },
          { hash: '0xc0', from: { hash: W }, to: null, value: '0' },
        ],
        next_page_params: null,
      },
    });
    const out = await fetchEvmHistory({ address: W, chain: 'ethereum', apiKey: 'k', fetch: f });
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ hash: '0xt1', value: '1000000', token: { symbol: 'USDT', decimals: 6 } });
    expect(out[1]).toMatchObject({ hash: '0xt2', value: '5' });
    expect(out[2]).toMatchObject({ hash: '0xt1', value: '0' });
    expect(out[2]!.token).toBeUndefined();
    expect(f.calls[0]).toContain('https://api.blockscout.com/1/api/v2/addresses/');
    expect(f.calls.every((c) => c.includes('apikey=k'))).toBe(true);
  });

  it('can target a specific explorer', async () => {
    const f = mockFetch({ 'token-transfers': { items: [], next_page_params: null }, '/transactions': { items: [], next_page_params: null } });
    await fetchEvmHistory({ address: W, explorerUrl: 'https://eth.blockscout.com/', apiKey: '', fetch: f });
    expect(f.calls[0]!.startsWith('https://eth.blockscout.com/api/v2/addresses/')).toBe(true);
  });

  it('resolves chain names and ids', () => {
    expect(resolveChainId('Base')).toBe(8453);
    expect(resolveChainId('42161')).toBe(42161);
    expect(() => resolveChainId('nope')).toThrow(/Unknown chain/);
  });

  it('surfaces HTTP errors without leaking the key', async () => {
    const f = mockFetch({});
    await expect(fetchEvmHistory({ address: W, chain: 1, apiKey: 'secret', fetch: f })).rejects.toThrow(/HTTP 404.*apikey=\*\*\*/);
  });
});

describe('TronGrid provider', () => {
  it('follows the fingerprint cursor and skips approvals', async () => {
    const me = 'TJmmqjb1DK9TTZbQXzRQ2AuA94z4gKAPFh';
    const token_info = { symbol: 'USDT', address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', decimals: 6, name: 'Tether USD' };
    const f = mockFetch({
      'fingerprint=abc': {
        data: [{ transaction_id: 'h2', token_info, block_timestamp: 1767225600000, from: 'TQrY8tryqsYVCYS3MFbtffiPp2ccyn4STm', to: me, type: 'Transfer', value: '7' }],
        meta: { page_size: 1 },
      },
      '/transactions/trc20': {
        data: [
          { transaction_id: 'h1', token_info, block_timestamp: 1767225600000, from: me, to: 'TQrY8tryqsYVCYS3MFbtffiPp2ccyn4STm', type: 'Transfer', value: '100' },
          { transaction_id: 'h0', token_info, block_timestamp: 1767225600000, from: me, to: 'TQrY8tryqsYVCYS3MFbtffiPp2ccyn4STm', type: 'Approval', value: '1' },
        ],
        meta: { fingerprint: 'abc', page_size: 2 },
      },
    });
    const out = await fetchTronHistory({ address: me, fetch: f });
    expect(out.map((t) => t.hash)).toEqual(['h1', 'h2']);
    expect(out[0]).toMatchObject({ token: { symbol: 'USDT', decimals: 6 }, timestamp: '2026-01-01T00:00:00.000Z' });
  });

  it('is selected by fetchHistory for chain "tron"', async () => {
    const f = mockFetch({ '/transactions/trc20': { data: [], meta: {} } });
    await fetchHistory('TJmmqjb1DK9TTZbQXzRQ2AuA94z4gKAPFh', { chain: 'tron', apiKey: 'x', fetch: f });
    expect(f.calls[0]).toContain('api.trongrid.io/v1/accounts/');
  });
});
