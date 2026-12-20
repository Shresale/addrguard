import { alphabetSize, comparableBody, detectFamily, normalize } from './address.js';
import type { AddressFamily, LookalikeMatch, MatchLevel, MatchThresholds } from './types.js';

export const DEFAULT_THRESHOLDS: Required<MatchThresholds> = { minBoth: 3, minEither: 4 };

export interface Similarity {
  family: AddressFamily | null;
  identical: boolean;
  /** Matching characters at the start, after the fixed prefix. */
  prefix: number;
  /** Matching characters at the end. */
  suffix: number;
}

/** Compare two addresses position by position from both ends. */
export function compareAddresses(a: string, b: string, family?: AddressFamily): Similarity {
  const fa = family ?? detectFamily(a);
  const fb = family ?? detectFamily(b);
  if (!fa || fa !== fb) return { family: null, identical: false, prefix: 0, suffix: 0 };
  if (normalize(a, fa) === normalize(b, fb)) {
    const len = comparableBody(a, fa).length;
    return { family: fa, identical: true, prefix: len, suffix: len };
  }
  const x = comparableBody(a, fa);
  const y = comparableBody(b, fb);
  let prefix = 0;
  while (prefix < x.length && prefix < y.length && x[prefix] === y[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < x.length - prefix &&
    suffix < y.length - prefix &&
    x[x.length - 1 - suffix] === y[y.length - 1 - suffix]
  )
    suffix++;
  return { family: fa, identical: false, prefix, suffix };
}

/** Classify a similarity as a lookalike, or `null` when it is not one. */
export function classify(sim: Similarity, thresholds: MatchThresholds = {}): MatchLevel | null {
  if (sim.identical || !sim.family) return null;
  const t = { ...DEFAULT_THRESHOLDS, ...thresholds };
  if (sim.prefix >= t.minBoth && sim.suffix >= t.minBoth) return 'dangerous';
  if (sim.prefix >= t.minEither || sim.suffix >= t.minEither) return 'suspicious';
  return null;
}

/** Human-readable odds that a random address matches `chars` characters, e.g. "1 in 16.8 million". */
export function formatOdds(alphabet: number, chars: number): string {
  const n = Math.pow(alphabet, chars);
  const units: [number, string][] = [
    [1e18, 'quintillion'],
    [1e15, 'quadrillion'],
    [1e12, 'trillion'],
    [1e9, 'billion'],
    [1e6, 'million'],
    [1e3, 'thousand'],
  ];
  for (const [size, name] of units) {
    if (n >= size) return `1 in ${(n / size).toFixed(1).replace(/\.0$/, '')} ${name}`;
  }
  return `1 in ${Math.round(n)}`;
}

/** Find every address in `candidates` that `address` imitates, strongest match first. */
export function findLookalikes(
  address: string,
  candidates: Iterable<string>,
  thresholds: MatchThresholds = {},
): LookalikeMatch[] {
  const family = detectFamily(address);
  if (!family) return [];
  const out: LookalikeMatch[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (detectFamily(c) !== family) continue;
    const key = normalize(c, family);
    if (seen.has(key)) continue;
    seen.add(key);
    const sim = compareAddresses(address, c, family);
    const level = classify(sim, thresholds);
    if (!level) continue;
    out.push({
      address: c,
      prefix: sim.prefix,
      suffix: sim.suffix,
      odds: formatOdds(alphabetSize(address, family), sim.prefix + sim.suffix),
      level,
    });
  }
  return out.sort((p, q) => {
    if (p.level !== q.level) return p.level === 'dangerous' ? -1 : 1;
    return q.prefix + q.suffix - (p.prefix + p.suffix);
  });
}
