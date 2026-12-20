import { detectFamily, normalize, shorten } from './address.js';
import { checksumStatus } from './checksum.js';
import { analyzeHistory, type EvidenceItem, type HistoryOptions } from './history.js';
import { findLookalikes } from './similarity.js';
import type { AddressFamily, CheckResult, Finding, MatchThresholds, Transfer, Verdict } from './types.js';

export interface CheckOptions extends MatchThresholds, HistoryOptions {
  /** Addresses the user trusts: an address book, saved contacts, past recipients. */
  trusted?: string[];
  /** The sending wallet. Needed together with `history`. */
  wallet?: string;
  /** The sending wallet's transfer history. Its real past recipients become trusted automatically. */
  history?: Transfer[];
  /** Force an address format instead of detecting it. */
  family?: AddressFamily;
}

const EVIDENCE_TEXT: Record<EvidenceItem['kind'], { severity: Finding['severity']; text: string }> = {
  'zero-value-spoof': {
    severity: 'danger',
    text: 'Your history shows a transfer "from you" to this address that you did not sign (a zero-value or spoofed transfer). This is the classic address-poisoning trick to plant the address in your history.',
  },
  'fake-token': {
    severity: 'danger',
    text: 'This address moved a fake token that copies the symbol of a token you use.',
  },
  'zero-value-incoming': {
    severity: 'warning',
    text: 'This address sent you a zero-value transfer, a common way to appear in your history.',
  },
  'dust-incoming': {
    severity: 'warning',
    text: 'This address sent you a tiny "dust" amount, a common way to appear in your history.',
  },
};

/**
 * Check a recipient address before sending funds to it.
 *
 * Works fully offline with `trusted`, and gets much stronger with `wallet` + `history`,
 * which reveal who the wallet really pays and which addresses were planted in its history.
 */
export function checkRecipient(recipient: string, opts: CheckOptions = {}): CheckResult {
  const r = recipient.trim();
  const family = detectFamily(r, opts.family);
  const findings: Finding[] = [];

  if (!family) {
    findings.push({ code: 'invalid-address', severity: 'danger', message: 'This is not a valid address in any supported format.' });
    return finish(r, null, 'dangerous', findings, []);
  }

  if (family === 'evm' && checksumStatus(r) === 'invalid') {
    findings.push({
      code: 'bad-checksum',
      severity: 'danger',
      message: 'The upper/lower-case letters do not match the EIP-55 checksum. The address was mistyped or altered.',
    });
  }

  const analysis = opts.wallet && opts.history ? analyzeHistory(opts.wallet, opts.history, opts) : null;
  const me = normalize(r, family);

  const trusted = new Map<string, string>();
  for (const t of opts.trusted ?? []) {
    if (detectFamily(t) === family) trusted.set(normalize(t, family), t.trim());
  }
  for (const [k, p] of analysis?.pastRecipients ?? []) trusted.set(k, p.address);

  const isTrusted = trusted.has(me);
  const others = [...trusted.entries()].filter(([k]) => k !== me).map(([, v]) => v);
  const lookalikes = findLookalikes(r, others, opts);

  for (const m of lookalikes) {
    if (isTrusted) {
      const mine = analysis?.pastRecipients.get(me)?.firstSent;
      const theirs = analysis?.pastRecipients.get(normalize(m.address, family))?.firstSent;
      const newer = mine && theirs ? mine > theirs : false;
      findings.push({
        code: 'lookalike-of-past-recipient',
        severity: newer ? 'danger' : 'warning',
        relatedAddress: m.address,
        message: newer
          ? `You have paid this address before, but only after paying ${shorten(m.address)}, which it imitates (${m.prefix} first and ${m.suffix} last characters match). An earlier payment may already have gone to a poisoner.`
          : `You have paid this address before, but it also resembles ${shorten(m.address)} (${m.prefix} first and ${m.suffix} last characters match). Make sure both are really yours.`,
      });
    } else {
      findings.push({
        code: m.level === 'dangerous' ? 'lookalike' : 'partial-lookalike',
        severity: m.level === 'dangerous' ? 'danger' : 'warning',
        relatedAddress: m.address,
        message:
          m.level === 'dangerous'
            ? `Looks like ${m.address}, an address you trust, but is a different address: the first ${m.prefix} and last ${m.suffix} characters match (odds of chance: ${m.odds}). This is how address poisoning works.`
            : `Partly matches ${m.address}, an address you trust (${m.prefix} first and ${m.suffix} last characters match). Compare the full address.`,
      });
    }
  }

  const ev = analysis?.evidence.get(me) ?? [];
  for (const kind of Object.keys(EVIDENCE_TEXT) as EvidenceItem['kind'][]) {
    const items = ev.filter((e) => e.kind === kind);
    if (!items.length) continue;
    findings.push({
      code: kind,
      severity: EVIDENCE_TEXT[kind].severity,
      message: EVIDENCE_TEXT[kind].text,
      evidence: items.map((e) => e.hash),
    });
  }

  if (isTrusted) {
    const p = analysis?.pastRecipients.get(me);
    findings.push({
      code: 'trusted',
      severity: 'info',
      message: p ? `You have sent to this exact address ${p.count} time(s) before.` : 'This exact address is in your trusted list.',
    });
  } else if (trusted.size > 0 && !findings.some((f) => f.severity !== 'info')) {
    findings.push({
      code: 'never-sent-before',
      severity: 'info',
      message: analysis ? 'You have never sent funds to this address.' : 'This address is not in your trusted list.',
    });
  }

  const verdict: Verdict = findings.some((f) => f.severity === 'danger')
    ? 'dangerous'
    : findings.some((f) => f.severity === 'warning')
      ? 'suspicious'
      : isTrusted
        ? 'trusted'
        : 'unknown';
  return finish(r, family, verdict, findings, lookalikes, trusted.size === 0 && !analysis);
}

function finish(
  recipient: string,
  family: AddressFamily | null,
  verdict: Verdict,
  findings: Finding[],
  lookalikes: CheckResult['lookalikes'],
  formatOnly = false,
): CheckResult {
  const order = { danger: 0, warning: 1, info: 2 } as const;
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  const top = findings[0];
  let summary: string;
  switch (verdict) {
    case 'dangerous':
      summary = `DO NOT SEND. ${top?.message ?? ''}`.trim();
      break;
    case 'suspicious':
      summary = `Be careful. ${top?.message ?? ''}`.trim();
      break;
    case 'trusted':
      summary = 'Looks safe: you have used this exact address before and nothing suspicious was found.';
      break;
    default:
      summary = formatOnly
        ? 'Valid address. No trusted addresses or history were given, so only the format was checked.'
        : 'New address: no lookalike or poisoning signs found, but you have not sent to it before. Verify it with the recipient.';
  }
  return { recipient, family, verdict, summary, findings, lookalikes };
}
