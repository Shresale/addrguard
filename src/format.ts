import { shorten } from './address.js';
import type { ScanResult } from './scan.js';
import type { CheckResult } from './types.js';

const ICON = { trusted: '✅', unknown: 'ℹ️ ', suspicious: '⚠️ ', dangerous: '⛔' } as const;

export function formatCheck(r: CheckResult): string {
  const lines = [`${ICON[r.verdict]} ${r.verdict.toUpperCase()}  ${r.recipient}`, `   ${r.summary}`];
  for (const f of r.findings.slice(1)) lines.push(`   - [${f.severity}] ${f.message}`);
  for (const m of r.lookalikes) {
    lines.push(`   lookalike of ${m.address}  (first ${m.prefix} + last ${m.suffix} chars match, ${m.odds})`);
  }
  return lines.join('\n');
}

export function formatScan(s: ScanResult): string {
  const lines = [`Wallet ${s.wallet}`, `${s.transfersAnalyzed} transfers analysed, ${s.pastRecipients} real recipients.`, s.summary];
  for (const a of s.attempts) {
    lines.push('');
    lines.push(`${a.youSentToIt ? '⛔ FUNDS SENT' : '⚠️  planted'}  ${a.poisoner}`);
    lines.push(`   imitates ${a.imitates} (first ${a.prefix} + last ${a.suffix} chars, ${a.odds})`);
    const kinds = [...new Set(a.evidence.map((e) => e.kind))];
    if (kinds.length) lines.push(`   evidence: ${kinds.join(', ')} (${a.evidence.length} tx)`);
    if (a.firstSeen) lines.push(`   first seen: ${a.firstSeen}`);
  }
  for (const t of s.fakeTokens) lines.push(`fake token: ${t.symbol} at ${shorten(t.contract, 8, 6)} imitates ${shorten(t.imitates, 8, 6)}`);
  return lines.join('\n');
}
