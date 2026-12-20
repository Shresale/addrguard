export type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export async function getJson(fetchImpl: FetchLike, url: string, headers: Record<string, string> = {}): Promise<any> {
  const res = await fetchImpl(url, { headers: { accept: 'application/json', ...headers } });
  if (!res.ok) throw new Error(`Request failed with HTTP ${res.status}: ${url.replace(/apikey=[^&]+/, 'apikey=***')}`);
  return res.json();
}

export const defaultFetch = (): FetchLike => {
  if (typeof globalThis.fetch !== 'function') throw new Error('No global fetch. Use Node.js 20+ or pass `fetch`.');
  return globalThis.fetch as unknown as FetchLike;
};
