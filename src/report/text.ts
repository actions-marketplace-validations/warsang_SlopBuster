import type { FindingPartition } from '../core/partition.ts';
import type { Finding, GateResult, RunResult } from '../core/types.ts';
import { gateStatusLabel, painter, type Painter } from './style.ts';

export interface TextOptions {
  readonly verbose: boolean;
  readonly color: boolean;
  readonly version: string;
  readonly partition: FindingPartition;
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + ' '.repeat(width - value.length);
}

function where(finding: Finding): string {
  if (finding.file === undefined) return '';
  return finding.line === undefined ? finding.file : `${finding.file}:${finding.line}`;
}

function colorForStatus(gate: GateResult, paint: Painter): string {
  const label = gateStatusLabel(gate);
  if (gate.status === 'pass') return paint.green(label);
  if (gate.status === 'fail' || gate.status === 'error') return paint.red(label);
  if (gate.status === 'warn') return paint.yellow(label);
  return paint.dim(label);
}

function gateDetail(gate: GateResult, paint: Painter): string {
  if (gate.status === 'skip') return paint.dim(gate.note ?? 'not detected');
  if (gate.kind === 'native') {
    return paint.dim(`${String(gate.metrics.findings ?? 0)} findings, ${String(gate.metrics.errors ?? 0)} errors`);
  }
  return paint.dim(`${gate.durationMs}ms`);
}

function renderGateTable(gates: readonly GateResult[], paint: Painter): readonly string[] {
  const idWidth = Math.max(6, ...gates.map((gate) => gate.id.length));
  const lines: string[] = [paint.dim(`${pad('gate', idWidth)}  ${pad('result', 6)} ${pad('score', 6)} ${pad('weight', 6)}`)];
  for (const gate of gates) {
    const score = gate.status === 'skip' ? paint.dim('  —  ') : pad(gate.score.toFixed(3).slice(0, 5), 6);
    lines.push(
      `${pad(gate.id, idWidth)}  ${pad(colorForStatus(gate, paint), 6)} ${score} ${pad(gate.weight.toFixed(1), 6)} ${gateDetail(gate, paint)}`,
    );
  }
  return lines;
}

function renderScoreLine(result: RunResult, paint: Painter): string {
  const baselineNote =
    result.baselineScore === null
      ? paint.dim('no baseline recorded')
      : result.score >= result.baselineScore
        ? paint.green(`baseline ${result.baselineScore.toFixed(1)}`)
        : paint.red(`baseline ${result.baselineScore.toFixed(1)}, lower than recorded`);
  return `${paint.bold('SlopBuster score')}  ${paint.bold(result.score.toFixed(1))} / 100   ${paint.dim(`floor ${result.minScore}`)}   ${baselineNote}`;
}

function findingLine(finding: Finding, paint: Painter, showHint: boolean): readonly string[] {
  const mark =
    finding.severity === 'error'
      ? paint.red('error')
      : finding.severity === 'warning'
        ? paint.yellow('warn ')
        : paint.dim('info ');
  const lines = [`  ${mark} ${paint.cyan(finding.rule)}  ${where(finding)}`, `        ${finding.message}`];
  if (finding.evidence !== undefined) lines.push(paint.dim(`        at: ${finding.evidence}`));
  if (showHint) lines.push(paint.dim(`        fix: ${finding.hint}`));
  return lines;
}

function renderFindings(partition: FindingPartition, options: TextOptions, paint: Painter): readonly string[] {
  const lines: string[] = [];
  const fresh = partition.fresh;
  const errors = fresh.filter((finding) => finding.severity === 'error');
  const warnings = fresh.filter((finding) => finding.severity === 'warning');
  const infos = fresh.filter((finding) => finding.severity === 'info');
  if (fresh.length === 0) {
    lines.push(
      partition.accepted.length === 0
        ? paint.green('No new findings.')
        : `${paint.green('No new findings.')} ${paint.dim(`${partition.accepted.length} finding(s) already in the ledger.`)}`,
    );
    return lines;
  }
  const ledgerNote =
    partition.accepted.length === 0 ? '' : paint.dim(` · ${partition.accepted.length} already in the ledger`);
  const infoNote = infos.length === 0 ? '' : `, ${infos.length} info`;
  lines.push(`${paint.bold('Findings')}  ${errors.length} error(s), ${warnings.length} warning(s)${infoNote}${ledgerNote}`);
  lines.push('');
  const candidates = options.verbose ? fresh : [...errors, ...warnings];
  const shown = candidates.slice(0, 40);
  let lastRule = '';
  for (const finding of shown) {
    const showHint = finding.severity !== 'info' && finding.rule !== lastRule;
    if (showHint) lastRule = finding.rule;
    lines.push(...findingLine(finding, paint, showHint));
  }
  if (candidates.length > shown.length) {
    lines.push(paint.dim(`  … ${candidates.length - shown.length} more, rerun with --verbose`));
  }
  if (!options.verbose && infos.length > 0) {
    lines.push(paint.dim(`  … ${infos.length} info finding(s) affect the score; rerun with --verbose to list them`));
  }
  return lines;
}

function renderRatchet(result: RunResult, paint: Painter): readonly string[] {
  if (result.ratchet.length === 0) return [];
  const lines = ['', paint.bold('Ratchet')];
  for (const violation of result.ratchet) {
    const mark =
      violation.kind === 'new' || violation.kind === 'grown' ? paint.red('block') : paint.yellow(violation.kind);
    lines.push(`  ${mark}  ${violation.message}`);
  }
  return lines;
}

function renderVerdict(result: RunResult, options: TextOptions, paint: Painter): readonly string[] {
  const color = result.verdict === 'pass' ? paint.green : result.verdict === 'warn' ? paint.yellow : paint.red;
  const lines = ['', `${paint.bold('Verdict')}  ${color(result.verdict.toUpperCase())}`];
  for (const reason of result.reasons.slice(0, options.verbose ? 50 : 5)) lines.push(paint.dim(`  ${reason}`));
  return lines;
}

function renderUnverified(result: RunResult, options: TextOptions, paint: Painter): readonly string[] {
  if (result.unverified.length === 0) return [];
  const lines = ['', paint.bold('Not checked')];
  for (const entry of result.unverified.slice(0, options.verbose ? 50 : 8)) lines.push(paint.dim(`  ${entry}`));
  return lines;
}

export function renderText(result: RunResult, options: TextOptions): string {
  const paint = painter(options.color);
  const seconds = (result.durationMs / 1000).toFixed(1);
  const header = `${paint.bold('SlopBuster')} ${options.version}  ${paint.dim(`${result.fileCount} files in scope · ${seconds}s`)}`;
  return [
    header,
    '',
    ...renderGateTable(result.gates, paint),
    '',
    renderScoreLine(result, paint),
    '',
    ...renderFindings(options.partition, options, paint),
    ...renderRatchet(result, paint),
    ...renderVerdict(result, options, paint),
    ...renderUnverified(result, options, paint),
  ].join('\n');
}
