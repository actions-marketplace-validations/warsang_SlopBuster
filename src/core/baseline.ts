import { existsSync, readFileSync } from 'node:fs';
import { ConfigError } from './errors.ts';
import type {
  Baseline,
  BaselineEntry,
  Finding,
  RatchetViolation,
  ResolvedConfig,
  RunResult,
} from './types.ts';

export const BASELINE_VERSION = 1;

export const LEDGER_SEVERITIES: ReadonlySet<string> = new Set(['error', 'warning']);

export const NO_FILE = '<scope>';

export function emptyBaseline(minScore: number): Baseline {
  return {
    version: BASELINE_VERSION,
    note: '',
    score: 0,
    minScore,
    ledger: {},
    exemptions: {},
    scopes: {},
  };
}

export function readBaseline(path: string): Baseline | null {
  if (!existsSync(path)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new ConfigError(`${path} is not valid JSON: ${(error as Error).message}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ConfigError(`${path} must contain a JSON object`);
  }
  const value = parsed as Record<string, unknown>;
  const ledger: Record<string, Record<string, BaselineEntry>> = {};
  const rawLedger = value.ledger;
  if (rawLedger !== undefined) {
    if (rawLedger === null || typeof rawLedger !== 'object' || Array.isArray(rawLedger)) {
      throw new ConfigError(`${path}: ledger must be an object`);
    }
    for (const [rule, files] of Object.entries(rawLedger as Record<string, unknown>)) {
      if (files === null || typeof files !== 'object' || Array.isArray(files)) {
        throw new ConfigError(`${path}: ledger.${rule} must be an object`);
      }
      const entries: Record<string, BaselineEntry> = {};
      for (const [file, raw] of Object.entries(files as Record<string, unknown>)) {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new ConfigError(`${path}: ledger.${rule}.${file} must be an object with a count`);
        }
        const entry = raw as Record<string, unknown>;
        const count = Number(entry.count);
        if (!Number.isInteger(count) || count < 0) {
          throw new ConfigError(`${path}: ledger.${rule}.${file}.count must be a non-negative integer`);
        }
        entries[file] = {
          count,
          reason: typeof entry.reason === 'string' ? entry.reason : undefined,
        };
      }
      ledger[rule] = entries;
    }
  }
  const exemptions: Record<string, Record<string, string>> = {};
  const rawExemptions = value.exemptions;
  if (rawExemptions !== undefined) {
    if (rawExemptions === null || typeof rawExemptions !== 'object' || Array.isArray(rawExemptions)) {
      throw new ConfigError(`${path}: exemptions must be an object`);
    }
    for (const [rule, files] of Object.entries(rawExemptions as Record<string, unknown>)) {
      if (files === null || typeof files !== 'object' || Array.isArray(files)) {
        throw new ConfigError(`${path}: exemptions.${rule} must be an object`);
      }
      const entries: Record<string, string> = {};
      for (const [file, reason] of Object.entries(files as Record<string, unknown>)) {
        if (typeof reason !== 'string' || reason.trim() === '') {
          throw new ConfigError(`${path}: exemptions.${rule}.${file} needs a non-empty reason`);
        }
        entries[file] = reason;
      }
      exemptions[rule] = entries;
    }
  }
  const scopes: Record<string, number> = {};
  const rawScopes = value.scopes;
  if (rawScopes !== undefined && rawScopes !== null && typeof rawScopes === 'object' && !Array.isArray(rawScopes)) {
    for (const [key, raw] of Object.entries(rawScopes as Record<string, unknown>)) {
      const score = Number(raw);
      if (Number.isFinite(score)) scopes[key] = score;
    }
  }
  return {
    version: Number(value.version ?? BASELINE_VERSION),
    note: typeof value.note === 'string' ? value.note : '',
    score: Number.isFinite(Number(value.score)) ? Number(value.score) : 0,
    minScore: Number.isFinite(Number(value.minScore)) ? Number(value.minScore) : 90,
    ledger,
    exemptions,
    scopes,
  };
}

export function fileKeyOf(finding: Finding): string {
  return finding.file ?? NO_FILE;
}

export function exemptionKeyOf(rule: string, file: string): string {
  return `${rule}\u0000${file}`;
}

export function staleExemptionViolations(
  baseline: Baseline | null,
  hits: ReadonlySet<string>,
): readonly RatchetViolation[] {
  if (baseline === null) return [];
  const violations: RatchetViolation[] = [];
  for (const [rule, files] of Object.entries(baseline.exemptions)) {
    for (const [file, reason] of Object.entries(files)) {
      if (hits.has(exemptionKeyOf(rule, file))) continue;
      violations.push({
        rule,
        file,
        severity: 'error',
        kind: 'stale',
        message:
          `the exemption for ${rule} in ${file} matched no finding this run, so it now exempts nothing. ` +
          `Remove it. Recorded reason: ${reason}`,
      });
    }
  }
  return violations;
}

export function isExempt(finding: Finding, baseline: Baseline): boolean {
  const ruleExemptions = baseline.exemptions[finding.rule];
  if (ruleExemptions === undefined) return false;
  return ruleExemptions[fileKeyOf(finding)] !== undefined;
}

export function countableFindings(findings: readonly Finding[], baseline: Baseline | null): readonly Finding[] {
  return findings.filter((finding) => {
    if (!LEDGER_SEVERITIES.has(finding.severity)) return false;
    if (baseline !== null && isExempt(finding, baseline)) return false;
    return true;
  });
}

export function countByRuleAndFile(findings: readonly Finding[]): ReadonlyMap<string, ReadonlyMap<string, number>> {
  const nested = new Map<string, Map<string, number>>();
  for (const finding of findings) {
    const files = nested.get(finding.rule) ?? new Map<string, number>();
    const key = fileKeyOf(finding);
    files.set(key, (files.get(key) ?? 0) + 1);
    nested.set(finding.rule, files);
  }
  return nested;
}

const SEVERITY_ORDER: Readonly<Record<Finding['severity'], number>> = { info: 0, warning: 1, error: 2 };

function worstSeverityFor(findings: readonly Finding[]): Finding['severity'] {
  let worst: Finding['severity'] = 'info';
  for (const finding of findings) {
    if (SEVERITY_ORDER[finding.severity] > SEVERITY_ORDER[worst]) worst = finding.severity;
  }
  return worst;
}

function severityByRuleAndFile(
  findings: readonly Finding[],
): ReadonlyMap<string, ReadonlyMap<string, Finding['severity']>> {
  const grouped = new Map<string, Map<string, Finding[]>>();
  for (const finding of findings) {
    const files = grouped.get(finding.rule) ?? new Map<string, Finding[]>();
    const key = fileKeyOf(finding);
    const list = files.get(key) ?? [];
    list.push(finding);
    files.set(key, list);
    grouped.set(finding.rule, files);
  }
  const result = new Map<string, Map<string, Finding['severity']>>();
  for (const [rule, files] of grouped) {
    const inner = new Map<string, Finding['severity']>();
    for (const [file, list] of files) inner.set(file, worstSeverityFor(list));
    result.set(rule, inner);
  }
  return result;
}

export function evaluateRatchet(
  run: RunResult,
  baseline: Baseline,
  config: ResolvedConfig,
): readonly RatchetViolation[] {
  const violations: RatchetViolation[] = [];
  const countable = countableFindings(run.findings, baseline);
  const current = countByRuleAndFile(countable);
  const severities = severityByRuleAndFile(countable);

  for (const [rule, files] of current) {
    for (const [file, count] of files) {
      const recorded = baseline.ledger[rule]?.[file]?.count ?? 0;
      if (count > recorded) {
        const kind = recorded === 0 ? 'new' : 'grown';
        violations.push({
          kind,
          rule,
          file,
          severity: severities.get(rule)?.get(file) ?? 'error',
          message:
            kind === 'new'
              ? `${rule}: new finding in ${file} is not in the ledger. Fix it, or record it deliberately with a reason.`
              : `${rule}: ${file} went from ${recorded} to ${count} findings. Fix what this change added.`,
        });
      }
    }
  }

  for (const [rule, files] of Object.entries(baseline.ledger)) {
    for (const [file, entry] of Object.entries(files)) {
      const count = current.get(rule)?.get(file) ?? 0;
      if (count < entry.count) {
        violations.push({
          kind: 'stale',
          rule,
          file,
          severity: 'error',
          message: `${rule}: ledger records ${entry.count} finding(s) in ${file} but only ${count} remain. Run \`slopbuster baseline --prune\` so the ledger matches the tree.`,
        });
      }
    }
  }

  if (run.score + run.tolerance < baseline.score && baseline.score > 0) {
    violations.push({
      kind: 'score',
      rule: '<score>',
      file: NO_FILE,
      severity: 'error',
      message: `score ${run.score.toFixed(1)} is below the recorded ${baseline.score.toFixed(1)}. A merge must not lower the score: fix what this change added, or re-baseline deliberately in the same commit.`,
    });
  }

  const floor = Math.max(config.minScore, baseline.minScore);
  if (run.score < floor) {
    violations.push({
      kind: 'floor',
      rule: '<score>',
      file: NO_FILE,
      severity: 'error',
      message: `score ${run.score.toFixed(1)} is below the ${floor} floor.`,
    });
  }

  return violations;
}

export function buildBaseline(
  run: RunResult,
  previous: Baseline | null,
  config: ResolvedConfig,
): Baseline {
  const ledger: Record<string, Record<string, BaselineEntry>> = {};
  const counts = countByRuleAndFile(countableFindings(run.findings, previous));
  for (const [rule, files] of [...counts].sort((left, right) => (left[0] < right[0] ? -1 : 1))) {
    const entries: Record<string, BaselineEntry> = {};
    for (const [file, count] of [...files].sort((left, right) => (left[0] < right[0] ? -1 : 1))) {
      const reason = previous?.ledger[rule]?.[file]?.reason;
      entries[file] = reason === undefined ? { count } : { count, reason };
    }
    ledger[rule] = entries;
  }
  return {
    version: BASELINE_VERSION,
    note: previous?.note ?? '',
    score: run.score,
    minScore: config.minScore,
    ledger,
    exemptions: previous?.exemptions ?? {},
    scopes: previous?.scopes ?? {},
  };
}

export function pruneBaseline(baseline: Baseline, run: RunResult): {
  readonly baseline: Baseline;
  readonly removed: readonly string[];
} {
  const current = countByRuleAndFile(countableFindings(run.findings, baseline));
  const ledger: Record<string, Record<string, BaselineEntry>> = {};
  const removed: string[] = [];
  for (const [rule, files] of Object.entries(baseline.ledger)) {
    const entries: Record<string, BaselineEntry> = {};
    for (const [file, entry] of Object.entries(files)) {
      const count = current.get(rule)?.get(file) ?? 0;
      if (count === 0) {
        removed.push(`${rule} ${file}`);
        continue;
      }
      entries[file] = { count: Math.min(count, entry.count), reason: entry.reason };
    }
    if (Object.keys(entries).length > 0) ledger[rule] = entries;
  }
  return { baseline: { ...baseline, ledger }, removed };
}

export function serializeBaseline(baseline: Baseline, config: ResolvedConfig): string {
  const sortedLedger: Record<string, Record<string, BaselineEntry>> = {};
  for (const rule of Object.keys(baseline.ledger).sort()) {
    const files = baseline.ledger[rule] ?? {};
    const sortedFiles: Record<string, BaselineEntry> = {};
    for (const file of Object.keys(files).sort()) {
      const entry = files[file] as BaselineEntry;
      sortedFiles[file] = entry.reason === undefined ? { count: entry.count } : { count: entry.count, reason: entry.reason };
    }
    sortedLedger[rule] = sortedFiles;
  }
  const payload = {
    version: baseline.version,
    _readme: [
      'Generated by `slopbuster baseline`. This file is the debt the project has accepted, not a place to hide a finding.',
      'score: the recorded SlopBuster score. A merge must not lower it.',
      'ledger: rule -> file -> count of findings the project has decided to live with. A count that goes up fails the gate.',
      'exemptions: rule -> file -> reason. An exemption removes the finding from scoring entirely, so the reason must stand on its own.',
      `minScore: the floor this file was written against (config says ${config.minScore}).`,
    ],
    score: Math.round(baseline.score * 10) / 10,
    minScore: baseline.minScore,
    ledger: sortedLedger,
    exemptions: baseline.exemptions,
    scopes: baseline.scopes,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}
