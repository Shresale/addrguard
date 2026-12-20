import { detectFamily, normalize } from './address.js';
import type { AddressFamily, Transfer } from './types.js';

export type EvidenceKind = 'zero-value-spoof' | 'zero-value-incoming' | 'dust-incoming' | 'fake-token';

export interface EvidenceItem {
  kind: EvidenceKind;
  hash: string;
  timestamp?: string;
  /** Token symbol, or the native coin when absent. */
  token?: string;
}

export interface PastRecipient {
  address: string;
  /** Earliest time the wallet sent value to this address, if timestamps are known. */
  firstSent?: string;
  count: number;
}

export interface FakeToken {
  contract: string;
  symbol: string;
  /** Contract of the real token with the same symbol that this wallet actually uses. */
  imitates: string;
}

export interface HistoryOptions {
  /** Incoming amounts below this many whole tokens count as dust. Default 0.001. */
  dustThreshold?: number;
}

export interface HistoryAnalysis {
  wallet: string;
  family: AddressFamily | null;
  /** Addresses the wallet really sent value to, keyed by normalised address. */
  pastRecipients: Map<string, PastRecipient>;
  /** Every address seen in the history other than the wallet, keyed by normalised address. */
  counterparties: Map<string, string>;
  /** Poisoning signals, keyed by the normalised address of the counterparty involved. */
  evidence: Map<string, EvidenceItem[]>;
  fakeTokens: FakeToken[];
  /** True when native transactions told us which transfers the wallet actually signed. */
  hasSignerInfo: boolean;
}

const isZero = (v: string): boolean => {
  try {
    return BigInt(v) === 0n;
  } catch {
    return false;
  }
};

const isDust = (t: Transfer, threshold: number): boolean => {
  const decimals = t.token ? t.token.decimals : 18;
  if (decimals === undefined || isZero(t.value)) return false;
  try {
    const whole = Number(BigInt(t.value)) / Math.pow(10, decimals);
    return whole < threshold;
  } catch {
    return false;
  }
};

const earlier = (a?: string, b?: string): string | undefined => {
  if (!a) return b;
  if (!b) return a;
  return a < b ? a : b;
};

/**
 * Work out, from a wallet's transfer history, who the wallet really pays,
 * which tokens are impersonations, and which counterparties look like poisoners.
 */
export function analyzeHistory(wallet: string, history: Transfer[], opts: HistoryOptions = {}): HistoryAnalysis {
  const family = detectFamily(wallet);
  const me = normalize(wallet, family);
  const key = (a: string) => normalize(a, detectFamily(a) ?? family);
  const dust = opts.dustThreshold ?? 0.001;

  // Native transactions sent by the wallet carry its signature. When we have them,
  // a token transfer "from" the wallet that is not one of these hashes was spoofed.
  const signed = new Set<string>();
  for (const t of history) if (!t.token && key(t.from) === me) signed.add(t.hash.toLowerCase());
  const hasSignerInfo = signed.size > 0;
  const isSigned = (t: Transfer) => (hasSignerInfo ? signed.has(t.hash.toLowerCase()) : true);

  // Decide which contract is the real one for each symbol: the one this wallet
  // sends with most (signed, non-zero), falling back to the one it sees most.
  const bySymbol = new Map<string, Map<string, { sent: number; seen: number; address: string }>>();
  for (const t of history) {
    if (!t.token?.symbol) continue;
    const sym = t.token.symbol.trim().toUpperCase();
    const c = key(t.token.address);
    const m = bySymbol.get(sym) ?? new Map();
    const e = m.get(c) ?? { sent: 0, seen: 0, address: t.token.address };
    e.seen++;
    if (key(t.from) === me && !isZero(t.value) && isSigned(t)) e.sent++;
    m.set(c, e);
    bySymbol.set(sym, m);
  }
  const fakeTokens: FakeToken[] = [];
  const fakeContracts = new Set<string>();
  for (const [symbol, contracts] of bySymbol) {
    if (contracts.size < 2) continue;
    const ranked = [...contracts.entries()].sort((a, b) => b[1].sent - a[1].sent || b[1].seen - a[1].seen);
    const [, real] = ranked[0]!;
    if (real.sent === 0) continue; // the wallet never used any of them: we cannot tell which is real
    for (const [c, e] of ranked.slice(1)) {
      fakeContracts.add(c);
      fakeTokens.push({ contract: e.address, symbol, imitates: real.address });
    }
  }

  const pastRecipients = new Map<string, PastRecipient>();
  const counterparties = new Map<string, string>();
  const evidence = new Map<string, EvidenceItem[]>();
  const addEvidence = (addr: string, item: EvidenceItem) => {
    const list = evidence.get(addr) ?? [];
    if (!list.some((x) => x.hash === item.hash && x.kind === item.kind)) list.push(item);
    evidence.set(addr, list);
  };

  for (const t of history) {
    const from = key(t.from);
    const to = key(t.to);
    const outgoing = from === me;
    const incoming = to === me;
    if (!outgoing && !incoming) continue;
    const other = outgoing ? to : from;
    const otherRaw = outgoing ? t.to : t.from;
    if (other === me || !otherRaw) continue;
    counterparties.set(other, otherRaw);

    const fake = t.token ? fakeContracts.has(key(t.token.address)) : false;
    const base: Omit<EvidenceItem, 'kind'> = {
      hash: t.hash,
      ...(t.timestamp ? { timestamp: t.timestamp } : {}),
      ...(t.token?.symbol ? { token: t.token.symbol } : {}),
    };
    // A native transaction you sent with no value is a contract call, not a payment.
    if (!t.token && outgoing && isZero(t.value)) continue;

    if (fake) {
      addEvidence(other, { kind: 'fake-token', ...base });
      continue;
    }
    if (outgoing) {
      if (isZero(t.value) || !isSigned(t)) {
        addEvidence(other, { kind: 'zero-value-spoof', ...base });
        continue;
      }
      const prev = pastRecipients.get(other);
      pastRecipients.set(other, {
        address: prev?.address ?? otherRaw,
        count: (prev?.count ?? 0) + 1,
        ...(earlier(prev?.firstSent, t.timestamp) ? { firstSent: earlier(prev?.firstSent, t.timestamp)! } : {}),
      });
    } else if (isZero(t.value)) {
      addEvidence(other, { kind: 'zero-value-incoming', ...base });
    } else if (isDust(t, dust)) {
      addEvidence(other, { kind: 'dust-incoming', ...base });
    }
  }

  return { wallet, family, pastRecipients, counterparties, evidence, fakeTokens, hasSignerInfo };
}
