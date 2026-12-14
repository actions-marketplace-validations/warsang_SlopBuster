import type { FindingPartition } from '../core/partition.ts';
import type { RunResult } from '../core/types.ts';

export function renderJson(result: RunResult, partition: FindingPartition, toolVersion: string): string {
  const payload = {
    tool: 'slopbuster',
    configVersion: result.configVersion,
    toolVersion: toolVersion,
    verdict: result.verdict,
    score: result.score,
    minScore: result.minScore,
    baselineScore: result.baselineScore,
    tolerance: result.tolerance,
    fileCount: result.fileCount,
    durationMs: result.durationMs,
    gates: result.gates.map((gate) => ({
      id: gate.id,
      title: gate.title,
      kind: gate.kind,
      status: gate.status,
      score: gate.score,
      weight: gate.weight,
      blocking: gate.blocking,
      durationMs: gate.durationMs,
      metrics: gate.metrics,
      note: gate.note ?? null,
      rules: gate.parts,
    })),
    findings: result.findings.map((finding) => ({
      rule: finding.rule,
      severity: finding.severity,
      file: finding.file ?? null,
      line: finding.line ?? null,
      column: finding.column ?? null,
      message: finding.message,
      hint: finding.hint,
      evidence: finding.evidence ?? null,
      accepted: partition.accepted.includes(finding),
    })),
    ratchet: result.ratchet,
    reasons: result.reasons,
    unverified: result.unverified,
    skippedAdapters: result.adaptersSkipped,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function renderSarif(result: RunResult, toolVersion: string): string {
  const rulesById = new Map<string, { id: string; name: string; shortDescription: string }>();
  for (const gate of result.gates) {
    for (const part of gate.parts) {
      rulesById.set(part.id, {
        id: part.id,
        name: part.title,
        shortDescription: part.title,
      });
    }
  }
  for (const finding of result.findings) {
    if (rulesById.has(finding.rule)) continue;
    rulesById.set(finding.rule, {
      id: finding.rule,
      name: finding.rule,
      shortDescription: finding.hint,
    });
  }
  const results = result.findings.map((finding) => ({
    ruleId: finding.rule,
    level: finding.severity === 'error' ? 'error' : finding.severity === 'warning' ? 'warning' : 'note',
    message: { text: finding.message },
    locations:
      finding.file === undefined
        ? []
        : [
            {
              physicalLocation: {
                artifactLocation: { uri: finding.file },
                region: {
                  startLine: finding.line ?? 1,
                  startColumn: finding.column ?? 1,
                },
              },
            },
          ],
    properties: { hint: finding.hint, evidence: finding.evidence ?? null },
  }));
  const payload = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'SlopBuster',
            informationUri: 'https://github.com/warsang/slopbuster',
            semanticVersion: toolVersion,
            rules: [...rulesById.values()].map((rule) => ({
              id: rule.id,
              name: rule.name,
              shortDescription: { text: rule.shortDescription },
            })),
          },
        },
        invocations: [
          {
            executionSuccessful: result.verdict !== 'fail',
            exitCode: result.verdict === 'fail' ? 1 : 0,
          },
        ],
        properties: {
          score: result.score,
          minScore: result.minScore,
          verdict: result.verdict,
        },
        results,
      },
    ],
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function renderMarkdown(result: RunResult, partition: FindingPartition): string {
  const lines: string[] = [];
  const badge =
    result.verdict === 'pass' ? '**PASS**' : result.verdict === 'warn' ? '**WARN**' : '**FAIL**';
  lines.push(`## SlopBuster: ${badge} ${result.score.toFixed(1)} / 100`);
  lines.push('');
  lines.push(`Floor \`${result.minScore}\` · baseline ${result.baselineScore === null ? 'none' : result.baselineScore.toFixed(1)} · ${result.fileCount} files scanned · ${(result.durationMs / 1000).toFixed(1)}s`);
  lines.push('');
  lines.push('| gate | result | score | weight | note |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const gate of result.gates) {
    lines.push(
      `| ${gate.id} | ${gate.status} | ${gate.status === 'skip' ? '—' : gate.score.toFixed(2)} | ${gate.weight} | ${gate.note ?? ''} |`,
    );
  }
  lines.push('');
  if (result.ratchet.length > 0) {
    lines.push('### Ratchet');
    lines.push('');
    for (const violation of result.ratchet) lines.push(`- \`${violation.kind}\` ${violation.message}`);
    lines.push('');
  }
  const blocking = partition.fresh.filter((finding) => finding.severity !== 'info');
  if (blocking.length > 0) {
    lines.push('### Findings that are not in the ledger');
    lines.push('');
    for (const finding of blocking.slice(0, 50)) {
      const place = finding.file === undefined ? '' : `\`${finding.file}${finding.line === undefined ? '' : `:${finding.line}`}\` `;
      lines.push(`- **${finding.rule}** ${place}${finding.message}`);
    }
    if (blocking.length > 50) lines.push(`- … ${blocking.length - 50} more`);
    lines.push('');
  }
  if (result.unverified.length > 0) {
    lines.push('<details><summary>Not checked</summary>');
    lines.push('');
    for (const entry of result.unverified) lines.push(`- ${entry}`);
    lines.push('');
    lines.push('</details>');
  }
  return `${lines.join('\n')}\n`;
}
