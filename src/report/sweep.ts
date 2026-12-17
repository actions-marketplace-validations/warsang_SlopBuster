import type { SweepCandidate, SweepEvidence, SweepLaneRow, SweepReport } from '../core/sweep.ts';
import type { Painter } from './style.ts';

const MAX_ROWS = 20;

const MAX_VALUE = 34;

function evidenceLine(evidence: readonly SweepEvidence[], limit: number): string {
  return evidence
    .slice(0, limit)
    .map((item) => `${item.path}:${item.line}`)
    .join(', ');
}

function group(paint: Painter, heading: string, candidates: readonly SweepCandidate[]): string {
  if (candidates.length === 0) return `${paint.bold(heading)}\n${paint.dim('  none in this tree')}`;
  const rows = candidates.slice(0, MAX_ROWS).map((candidate) => ({
    files: candidate.files,
    evidence: candidate.evidence,
    body: candidate.kind === 'shared-literal' ? `'${candidate.value}'` : candidate.value,
  }));
  const width = Math.max(0, ...rows.map((row) => Math.min(row.body.length, MAX_VALUE)));
  const lines = rows.map((row) => {
    const value = row.body.length > MAX_VALUE ? `${row.body.slice(0, MAX_VALUE - 1)}…` : row.body;
    return `  ${value.padEnd(width)}  ${String(row.files).padStart(3)} file(s)  ${evidenceLine(row.evidence, 2)}`;
  });
  const rest =
    candidates.length > MAX_ROWS
      ? [paint.dim(`  ${candidates.length - MAX_ROWS} more, not shown here; --format json carries all of them`)]
      : [];
  return [`${paint.bold(heading)}`, ...lines, ...rest].join('\n');
}

function stateLabel(paint: Painter, row: SweepLaneRow): string {
  if (row.state === 'evidence') return paint.green('evidence');
  if (row.state === 'waived') return paint.yellow('waived  ');
  if (row.state === 'debt') return paint.red('debt    ');
  return paint.dim('missing ');
}

function laneLines(paint: Painter, lanes: readonly SweepLaneRow[]): readonly string[] {
  const width = Math.max(0, ...lanes.map((row) => row.lane.length));
  const lines: string[] = [];
  for (const row of lanes) {
    const where =
      row.files === 0
        ? paint.dim('no signal in this tree')
        : `${String(row.files).padStart(3)} file(s)  ${evidenceLine(row.evidence, 2)}`;
    lines.push(`  ${row.lane.padEnd(width)}  ${stateLabel(paint, row)}  ${where}`);
    if (row.note !== null) lines.push(paint.dim(`      ${row.note}`));
    else if (row.state === 'missing') lines.push(paint.dim(`      not classified. It asks: ${row.question}`));
  }
  return lines;
}

export function renderSweep(report: SweepReport, paint: Painter): string {
  const literals = report.candidates.filter((candidate) => candidate.kind === 'shared-literal');
  const names = report.candidates.filter((candidate) => candidate.kind === 'unit-name');
  const unread =
    report.unread.length === 0
      ? []
      : [
          paint.dim(
            `not read  ${report.unread.length} file(s) over 4 MB, so nothing in them is a candidate: ${report.unread
              .slice(0, 2)
              .join(', ')}${report.unread.length > 2 ? ', …' : ''}`,
          ),
          '',
        ];
  const lines = [
    `${paint.bold('sweep')}  ${report.scanned} code file(s) · ${report.candidates.length} ontology candidate(s) · ${report.lanes.length} lanes`,
    '',
    ...unread,
    paint.dim('candidates are questions, not findings: nothing here fails a run'),
    '',
    group(paint, 'literals  a value written in two files with no invariant owning it', literals),
    '',
    group(paint, 'names  a word that carries a unit or a closed set, used in two files', names),
    '',
    `${paint.bold('lanes')}  the signal each risk lane can see in the tree`,
    ...laneLines(paint, report.lanes),
    '',
    paint.dim(
      'answer a row in the ontology file, in the invariants, or in the assurance ledger; this command fails no run',
    ),
  ];
  return `${lines.join('\n')}\n`;
}
