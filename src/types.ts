/** Address formats addrguard understands. */
export type AddressFamily = 'evm' | 'tron' | 'solana' | 'bitcoin';

/** A token contract reference. `undefined` token on a transfer means the chain's native coin. */
export interface TokenRef {
  /** Contract address of the token. */
  address: string;
  symbol?: string;
  decimals?: number;
}

/**
 * One value movement in a wallet's history, normalised across chains.
 * `value` is an integer string in the token's smallest unit (wei, sun, ...).
 */
export interface Transfer {
  hash: string;
  from: string;
  to: string;
  value: string;
  /** Omit for native coin transfers (ETH, TRX, ...). */
  token?: TokenRef;
  /** ISO 8601 timestamp, if known. */
  timestamp?: string;
}

export type Severity = 'info' | 'warning' | 'danger';

export type FindingCode =
  | 'invalid-address'
  | 'bad-checksum'
  | 'trusted'
  | 'never-sent-before'
  | 'lookalike'
  | 'partial-lookalike'
  | 'lookalike-of-past-recipient'
  | 'zero-value-spoof'
  | 'zero-value-incoming'
  | 'dust-incoming'
  | 'fake-token';

export interface Finding {
  code: FindingCode;
  severity: Severity;
  message: string;
  /** The trusted address this finding relates to, if any. */
  relatedAddress?: string;
  /** Transaction hashes that back this finding. */
  evidence?: string[];
}

export type MatchLevel = 'dangerous' | 'suspicious';

export interface LookalikeMatch {
  /** The trusted address that the checked address resembles. */
  address: string;
  /** Number of matching characters at the start (after any fixed prefix such as `0x`). */
  prefix: number;
  /** Number of matching characters at the end. */
  suffix: number;
  /** Chance that a random address would match this much, e.g. "1 in 16.8 million". */
  odds: string;
  level: MatchLevel;
}

export type Verdict = 'trusted' | 'unknown' | 'suspicious' | 'dangerous';

export interface CheckResult {
  recipient: string;
  family: AddressFamily | null;
  verdict: Verdict;
  /** One-line, human-readable summary suitable for showing to a user or an AI agent. */
  summary: string;
  findings: Finding[];
  lookalikes: LookalikeMatch[];
}

/** Thresholds for what counts as a lookalike. */
export interface MatchThresholds {
  /** Start AND end must both match at least this many characters to be "dangerous". Default 3. */
  minBoth?: number;
  /** Start OR end matching at least this many characters is "suspicious". Default 4. */
  minEither?: number;
}
