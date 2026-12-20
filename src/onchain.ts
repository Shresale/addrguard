import { checkRecipient, type CheckOptions } from './check.js';
import { EVM_CHAINS, fetchEvmHistory } from './providers/blockscout.js';
import type { FetchLike } from './providers/http.js';
import { fetchTronHistory } from './providers/trongrid.js';
import { scanWallet, type ScanOptions } from './scan.js';
import type { CheckResult, Transfer } from './types.js';
import type { ScanResult } from './scan.js';

export const SUPPORTED_CHAINS = [...Object.keys(EVM_CHAINS), 'tron'] as const;

export interface FetchHistoryOptions {
  /** `tron`, an EVM chain name (`ethereum`, `base`, ...) or a numeric EVM chain id. */
  chain: string | number;
  /** API key for Blockscout (EVM) or TronGrid (Tron). Falls back to BLOCKSCOUT_API_KEY / TRONGRID_API_KEY. */
  apiKey?: string;
  /** EVM only: use a specific Blockscout explorer instead of the multichain API. */
  explorerUrl?: string;
  maxPages?: number;
  fetch?: FetchLike;
}

/** Download a wallet's transfer history from a public indexer. */
export function fetchHistory(address: string, o: FetchHistoryOptions): Promise<Transfer[]> {
  const common = {
    address,
    ...(o.apiKey ? { apiKey: o.apiKey } : {}),
    ...(o.maxPages ? { maxPages: o.maxPages } : {}),
    ...(o.fetch ? { fetch: o.fetch } : {}),
  };
  if (String(o.chain).toLowerCase() === 'tron') return fetchTronHistory(common);
  return fetchEvmHistory({ ...common, chain: o.chain, ...(o.explorerUrl ? { explorerUrl: o.explorerUrl } : {}) });
}

/** Fetch the sender's history, then check the recipient against it. */
export async function checkRecipientOnChain(
  wallet: string,
  recipient: string,
  o: FetchHistoryOptions & Omit<CheckOptions, 'wallet' | 'history'>,
): Promise<CheckResult> {
  const history = await fetchHistory(wallet, o);
  return checkRecipient(recipient, { ...o, wallet, history });
}

/** Fetch a wallet's history and list every poisoning attempt in it. */
export async function scanWalletOnChain(wallet: string, o: FetchHistoryOptions & ScanOptions): Promise<ScanResult> {
  const history = await fetchHistory(wallet, o);
  return scanWallet(wallet, history, o);
}
