import { detectFamily, normalize } from './address.js';
import { analyzeHistory, type EvidenceItem, type FakeToken, type HistoryOptions } from './history.js';
import { findLookalikes } from './similarity.js';
import type { AddressFamily, MatchLevel, MatchThresholds, Transfer } from './types.js';

export interface PoisoningAttempt {
  /** The lookalike address that was planted in the history. */
  poisoner: string;
  /** The real address it imitates (one the wallet actually paid). */
  imitates: string;
  prefix: number;
  suffix: number;
  odds: string;
  level: MatchLevel;
  evidence: EvidenceItem[];
  /** Earliest timestamp of any evidence, if known. */
  firstSeen?: string;
  /** True when the wallet actually sent funds to the poisoner: a likely loss. */
  youSentToIt: boolean;
}

export interface ScanResult {
  wallet: string;
  family: AddressFamily | null;
  transfersAnalyzed: number;
  pastRecipients: number;
  attempts: PoisoningAttempt[];
  fakeTokens: FakeToken[];
  summary: string;
}

export interface ScanOptions extends MatchThresholds, HistoryOptions {}

/** Find every address-poisoning attempt in a wallet's history. */
export function scanWallet(wallet: string, history: Transfer[], opts: ScanOptions = {}): ScanResult {
  const family = detectFamily(wallet);
  const a = analyzeHistory(wallet, history, opts);
  const attempts: PoisoningAttempt[] = [];

  for (const [key, raw] of a.counterparties) {
    const candidates = [...a.pastRecipients.entries()].filter(([k]) => k !== key).map(([, p]) => p.address);
    const matches = findLookalikes(raw, candidates, opts);
    if (!matches.length) continue;
    const ev = a.evidence.get(key) ?? [];
    const sentTo = a.pastRecipients.get(key);

    for (const m of matches) {
      const target = a.pastRecipients.get(normalize(m.address, family))!;
      // When both were paid, the one paid first is the original.
      if (sentTo && sentTo.firstSent && target.firstSent && sentTo.firstSent < target.firstSent) continue;
      if (m.level === 'suspicious' && ev.length === 0) continue;
      const firstSeen = ev.map((e) => e.timestamp).filter(Boolean).sort()[0];
      attempts.push({
        poisoner: raw,
        imitates: m.address,
        prefix: m.prefix,
        suffix: m.suffix,
        odds: m.odds,
        level: m.level,
        evidence: ev,
        ...(firstSeen ? { firstSeen } : {}),
        youSentToIt: Boolean(sentTo),
      });
      break; // strongest match is enough
    }
  }

  attempts.sort((x, y) => Number(y.youSentToIt) - Number(x.youSentToIt) || (x.level === y.level ? 0 : x.level === 'dangerous' ? -1 : 1));
  const losses = attempts.filter((x) => x.youSentToIt).length;
  const summary = attempts.length
    ? `Found ${attempts.length} poisoning attempt(s) imitating addresses this wallet pays` +
      (losses ? `, and ${losses} where this wallet already sent funds to the lookalike.` : '. No funds were sent to them.')
    : a.pastRecipients.size
      ? `No poisoning attempts found among ${a.counterparties.size} counterparties.`
      : 'This wallet has not sent funds to anyone in the analysed history, so there is nothing to imitate yet.';

  return {
    wallet,
    family,
    transfersAnalyzed: history.length,
    pastRecipients: a.pastRecipients.size,
    attempts,
    fakeTokens: a.fakeTokens,
    summary,
  };
}
