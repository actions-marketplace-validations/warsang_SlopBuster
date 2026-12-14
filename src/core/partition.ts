import type { Baseline, Finding } from './types.ts';
import { countByRuleAndFile, fileKeyOf, isExempt, LEDGER_SEVERITIES } from './baseline.ts';

export interface FindingPartition {
  readonly fresh: readonly Finding[];
  readonly accepted: readonly Finding[];
}

export function partitionFindings(findings: readonly Finding[], baseline: Baseline | null): FindingPartition {
  if (baseline === null) return { fresh: findings, accepted: [] };
  const counted = countByRuleAndFile(findings.filter((finding) => LEDGER_SEVERITIES.has(finding.severity) && !isExempt(finding, baseline)));
  const remaining = new Map<string, number>();
  for (const [rule, files] of counted) {
    for (const [file] of files) {
      const recorded = baseline.ledger[rule]?.[file]?.count ?? 0;
      if (recorded > 0) remaining.set(`${rule}\u0000${file}`, recorded);
    }
  }
  const fresh: Finding[] = [];
  const accepted: Finding[] = [];
  for (const finding of findings) {
    if (isExempt(finding, baseline)) {
      accepted.push(finding);
      continue;
    }
    if (!LEDGER_SEVERITIES.has(finding.severity)) {
      fresh.push(finding);
      continue;
    }
    const key = `${finding.rule}\u0000${fileKeyOf(finding)}`;
    const left = remaining.get(key) ?? 0;
    if (left > 0) {
      remaining.set(key, left - 1);
      accepted.push(finding);
      continue;
    }
    fresh.push(finding);
  }
  return { fresh, accepted };
}
