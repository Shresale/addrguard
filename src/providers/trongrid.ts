import type { Transfer } from '../types.js';
import { defaultFetch, getJson, type FetchLike } from './http.js';

export interface TronGridOptions {
  address: string;
  /** TronGrid API key. Optional; defaults to the TRONGRID_API_KEY env var. */
  apiKey?: string;
  /** Pages of 200 transfers to read. Default 3. */
  maxPages?: number;
  /** Override the API host, e.g. for Shasta or Nile testnets. */
  apiUrl?: string;
  fetch?: FetchLike;
}

/** Fetch a Tron wallet's TRC-20 transfers from TronGrid, normalised to `Transfer`. */
export async function fetchTronHistory(o: TronGridOptions): Promise<Transfer[]> {
  const fetchImpl = o.fetch ?? defaultFetch();
  const apiKey = o.apiKey ?? (typeof process !== 'undefined' ? process.env.TRONGRID_API_KEY : undefined);
  const host = (o.apiUrl ?? 'https://api.trongrid.io').replace(/\/+$/, '');
  const headers: Record<string, string> = apiKey ? { 'TRON-PRO-API-KEY': apiKey } : {};
  const out: Transfer[] = [];
  let fingerprint: string | undefined;
  for (let page = 0; page < (o.maxPages ?? 3); page++) {
    const params = new URLSearchParams({ limit: '200', only_confirmed: 'true' });
    if (fingerprint) params.set('fingerprint', fingerprint);
    const body = await getJson(fetchImpl, `${host}/v1/accounts/${o.address}/transactions/trc20?${params}`, headers);
    for (const it of Array.isArray(body?.data) ? body.data : []) {
      if (it?.type && it.type !== 'Transfer') continue;
      const ti = it?.token_info ?? {};
      if (!it?.transaction_id || !it?.from || !it?.to || !ti.address) continue;
      out.push({
        hash: it.transaction_id,
        from: it.from,
        to: it.to,
        value: String(it.value ?? '0'),
        token: {
          address: ti.address,
          ...(ti.symbol ? { symbol: String(ti.symbol) } : {}),
          ...(ti.decimals !== undefined ? { decimals: Number(ti.decimals) } : {}),
        },
        ...(it.block_timestamp ? { timestamp: new Date(Number(it.block_timestamp)).toISOString() } : {}),
      });
    }
    fingerprint = body?.meta?.fingerprint;
    if (!fingerprint) break;
  }
  return out;
}
