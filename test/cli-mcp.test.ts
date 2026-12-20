import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../src/cli.js';
import { createServer } from '../src/mcp-server.js';
import type { FetchLike } from '../src/index.js';
import { FRIEND, ME, POISON, evmHistory } from './fixtures.js';

describe('CLI', () => {
  let out: string[];
  beforeEach(() => {
    out = [];
    vi.spyOn(console, 'log').mockImplementation((s: string) => void out.push(s));
  });
  afterEach(() => vi.restoreAllMocks());

  it('compare explains the match', async () => {
    expect(await main(['compare', FRIEND, POISON])).toBe(0);
    expect(out[0]).toMatch(/Different addresses\. First 4 and last 4 characters match \(chance of that at random: 1 in 4\.3 billion\)/);
  });

  it('check exits 3 on a dangerous recipient and prints JSON', async () => {
    const code = await main(['check', POISON, '--trusted', FRIEND, '--json']);
    expect(code).toBe(3);
    expect(JSON.parse(out[0]!).verdict).toBe('dangerous');
  });

  it('check and scan read a history file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'addrguard-'));
    const file = join(dir, 'history.json');
    writeFileSync(file, JSON.stringify(evmHistory));
    expect(await main(['check', FRIEND, '--wallet', ME, '--history', file])).toBe(0);
    expect(out[0]).toMatch(/TRUSTED/);
    expect(await main(['scan', ME, '--history', file])).toBe(2);
    expect(out[1]).toMatch(/planted/);
  });

  it('prints help', async () => {
    expect(await main([])).toBe(0);
    expect(out[0]).toMatch(/Usage:/);
  });

  it('rejects unknown commands', async () => {
    await expect(main(['nope'])).rejects.toThrow(/Unknown command/);
  });
});

describe('MCP server', () => {
  async function connect(fetchImpl?: FetchLike) {
    const server = createServer(fetchImpl ? { fetch: fetchImpl } : {});
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '1.0.0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    return client;
  }
  const text = (r: any) => (r.content[0] as { text: string }).text;

  it('lists three read-only tools', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['check_recipient', 'compare_addresses', 'scan_wallet']);
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
  });

  it('check_recipient blocks a lookalike', async () => {
    const client = await connect();
    const r = await client.callTool({ name: 'check_recipient', arguments: { recipient: POISON, trusted: [FRIEND] } });
    expect(text(r)).toMatch(/^Verdict: DANGEROUS\. DO NOT SEND/);
  });

  it('scan_wallet fetches history through the provider', async () => {
    const usdt = { address_hash: '0xdac17f958d2ee523a2206206994597c13d831ec7', symbol: 'USDT', decimals: '6' };
    const fake = { address_hash: '0xdac1700000000000000000000000000000000ec7', symbol: 'USDT', decimals: '6' };
    const fetchImpl: FetchLike = async (url) => ({
      ok: true,
      status: 200,
      json: async () =>
        url.includes('token-transfers')
          ? {
              items: [
                { transaction_hash: '0xa1', from: { hash: ME }, to: { hash: FRIEND }, total: { value: '500000000', decimals: '6' }, token: usdt },
                { transaction_hash: '0xb1', from: { hash: ME }, to: { hash: POISON }, total: { value: '0', decimals: '6' }, token: usdt },
                { transaction_hash: '0xb2', from: { hash: POISON }, to: { hash: ME }, total: { value: '500000000', decimals: '6' }, token: fake },
              ],
              next_page_params: null,
            }
          : { items: [{ hash: '0xa1', from: { hash: ME }, to: { hash: usdt.address_hash }, value: '0' }], next_page_params: null },
    });
    const client = await connect(fetchImpl);
    const r = await client.callTool({ name: 'scan_wallet', arguments: { wallet: ME, chain: 'ethereum' } });
    const body = JSON.parse(text(r).split('\n\n').slice(1).join('\n\n'));
    expect(body.attempts[0]).toMatchObject({ poisoner: POISON, imitates: FRIEND });
  });

  it('compare_addresses says DIFFERENT', async () => {
    const client = await connect();
    const r = await client.callTool({ name: 'compare_addresses', arguments: { a: FRIEND, b: POISON } });
    expect(text(r)).toMatch(/DIFFERENT/);
  });
});
