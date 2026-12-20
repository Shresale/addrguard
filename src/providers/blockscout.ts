import type { Transfer } from '../types.js';
import { defaultFetch, getJson, type FetchLike } from './http.js';

/** Chain names accepted in place of numeric chain ids. */
export const EVM_CHAINS: Record<string, number> = {
  ethereum: 1,
  optimism: 10,
  bsc: 56,
  gnosis: 100,
  polygon: 137,
  base: 8453,
  arbitrum: 42161,
  celo: 42220,
  linea: 59144,
  scroll: 534352,
};

export interface BlockscoutOptions {
  address: string;
  /** Chain name from `EVM_CHAINS` or a numeric chain id. Used with the Blockscout PRO API. */
  chain?: string | number;
  /**
   * Base URL of a Blockscout explorer, e.g. `https://eth.blockscout.com`.
   * When set, requests go to `${explorerUrl}/api/v2/...` instead of the multichain PRO API.
   */
  explorerUrl?: string;
  /** Blockscout API key (free at dev.blockscout.com). Defaults to the BLOCKSCOUT_API_KEY env var. */
  apiKey?: string;
  /** Pages to read per list (50 items each). Default 4. */
  maxPages?: number;
  fetch?: FetchLike;
}

export function resolveChainId(chain: string | number): number {
  if (typeof chain === 'number') return chain;
  if (/^\d+$/.test(chain)) return Number(chain);
  const id = EVM_CHAINS[chain.toLowerCase()];
  if (!id) throw new Error(`Unknown chain "${chain}". Use one of: ${Object.keys(EVM_CHAINS).join(', ')}, or a numeric chain id.`);
  return id;
}

function baseUrl(o: BlockscoutOptions): string {
  if (o.explorerUrl) return o.explorerUrl.replace(/\/+$/, '');
  if (o.chain === undefined) throw new Error('Pass `chain` or `explorerUrl`.');
  return `https://api.blockscout.com/${resolveChainId(o.chain)}`;
}

async function paged(o: BlockscoutOptions, path: string, query: Record<string, string>): Promise<any[]> {
  const fetchImpl = o.fetch ?? defaultFetch();
  const apiKey = o.apiKey ?? (typeof process !== 'undefined' ? process.env.BLOCKSCOUT_API_KEY : undefined);
  const items: any[] = [];
  let next: Record<string, unknown> | null = {};
  for (let page = 0; page < (o.maxPages ?? 4) && next; page++) {
    const params = new URLSearchParams(query);
    for (const [k, v] of Object.entries(next)) if (v !== null && v !== undefined) params.set(k, String(v));
    if (apiKey) params.set('apikey', apiKey);
    const body = await getJson(fetchImpl, `${baseUrl(o)}/api/v2/addresses/${o.address}/${path}?${params}`);
    items.push(...(Array.isArray(body?.items) ? body.items : []));
    next = body?.next_page_params ?? null;
  }
  return items;
}

const hashOf = (x: any): string => (typeof x === 'string' ? x : (x?.hash ?? ''));

/**
 * Fetch an EVM wallet's ERC-20 transfers and native transactions from Blockscout,
 * normalised to `Transfer`. Native transactions let addrguard tell which token
 * transfers the wallet really signed.
 */
export async function fetchEvmHistory(o: BlockscoutOptions): Promise<Transfer[]> {
  const [tokens, txs] = await Promise.all([
    paged(o, 'token-transfers', { type: 'ERC-20' }),
    paged(o, 'transactions', {}),
  ]);
  const out: Transfer[] = [];
  for (const it of tokens) {
    const tokenAddr = it?.token?.address_hash ?? it?.token?.address;
    if (!tokenAddr) continue;
    const decimals = it?.total?.decimals ?? it?.token?.decimals;
    out.push({
      hash: it.transaction_hash ?? it.tx_hash ?? '',
      from: hashOf(it.from),
      to: hashOf(it.to),
      value: String(it?.total?.value ?? '0'),
      token: {
        address: tokenAddr,
        ...(it.token.symbol ? { symbol: String(it.token.symbol) } : {}),
        ...(decimals !== undefined && decimals !== null ? { decimals: Number(decimals) } : {}),
      },
      ...(it.timestamp ? { timestamp: it.timestamp } : {}),
    });
  }
  for (const it of txs) {
    if (!it?.to) continue; // contract creation
    out.push({
      hash: it.hash ?? '',
      from: hashOf(it.from),
      to: hashOf(it.to),
      value: String(it.value ?? '0'),
      ...(it.timestamp ? { timestamp: it.timestamp } : {}),
    });
  }
  return out.filter((t) => t.hash && t.from && t.to);
}
