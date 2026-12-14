import type { Finding, ParseMode, Severity } from './types.ts';
import { truncate } from './registry.ts';
import { CONFIG_FILENAME } from './literals.ts';

export interface ParseInput {
  readonly adapterId: string;
  readonly mode: ParseMode;
  readonly stdout: string;
  readonly stderr: string;
  readonly status: number | null;
  readonly pattern?: string | undefined;
  readonly minScore: number;
  readonly rel: (path: string) => string;
}

export interface ParsedOutput {
  readonly findings: readonly Finding[];
  readonly metrics: Readonly<Record<string, number | string>>;
  readonly passed: boolean;
  readonly note?: string | undefined;
}

const DEFAULT_STREAM_PATTERN =
  '^(?<file>[^\\s:][^:]*?):(?<line>\\d+)(?::(?<column>\\d+))?[:\\s]\\s*(?<message>.+)$';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function findingOf(
  adapterId: string,
  severity: Severity,
  message: string,
  hint: string,
  where: {
    readonly file?: string | undefined;
    readonly line?: number | undefined;
    readonly column?: number | undefined;
  } = {},
): Finding {
  return {
    rule: `adapter:${adapterId}`,
    severity,
    message: truncate(message, 300),
    hint,
    file: where.file,
    line: where.line,
    column: where.column,
  };
}

function parseEslintJson(input: ParseInput): ParsedOutput {
  const findings: Finding[] = [];
  let files = 0;
  let errors = 0;
  let warnings = 0;
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.stdout.trim() === '' ? '[]' : input.stdout);
  } catch {
    return {
      findings: [findingOf(input.adapterId, 'error', 'eslint produced output that is not JSON', 'run the eslint command by hand to see the real error')],
      metrics: {},
      passed: false,
    };
  }
  if (!Array.isArray(parsed)) return { findings: [], metrics: {}, passed: input.status === 0 };
  for (const entry of parsed) {
    if (entry === null || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const filePath = typeof record.filePath === 'string' ? input.rel(record.filePath) : undefined;
    const messages = Array.isArray(record.messages) ? record.messages : [];
    if (messages.length > 0) files += 1;
    for (const raw of messages) {
      if (raw === null || typeof raw !== 'object') continue;
      const message = raw as Record<string, unknown>;
      const severity = Number(message.severity) === 1 ? 'warning' : 'error';
      if (severity === 'error') errors += 1;
      else warnings += 1;
      const ruleId = typeof message.ruleId === 'string' ? message.ruleId : 'eslint';
      findings.push(
        findingOf(input.adapterId, severity, `${ruleId}: ${String(message.message ?? '')}`, 'fix the violation; do not add an inline suppression', {
          file: filePath,
          line: typeof message.line === 'number' ? message.line : undefined,
          column: typeof message.column === 'number' ? message.column : undefined,
        }),
      );
    }
  }
  return {
    findings,
    metrics: { errors, warnings, files },
    passed: errors === 0 && warnings === 0,
  };
}

function parseSarif(input: ParseInput): ParsedOutput {
  const findings: Finding[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.stdout);
  } catch {
    return {
      findings: [findingOf(input.adapterId, 'error', 'the tool produced output that is not SARIF', 'run the command by hand to see the real error')],
      metrics: {},
      passed: false,
    };
  }
  const payload = asRecord(parsed);
  if (payload === null) {
    return {
      findings: [findingOf(input.adapterId, 'error', 'the tool produced JSON that is not a SARIF log', 'SARIF is an object with a runs array; null and [] are not SARIF')],
      metrics: {},
      passed: false,
    };
  }
  const runs = payload['runs'];
  if (!Array.isArray(runs)) return { findings: [], metrics: {}, passed: input.status === 0 };
  for (const run of runs) {
    if (run === null || typeof run !== 'object') continue;
    const results = (run as { results?: unknown }).results;
    if (!Array.isArray(results)) continue;
    for (const raw of results) {
      if (raw === null || typeof raw !== 'object') continue;
      const result = raw as Record<string, unknown>;
      const level = typeof result.level === 'string' ? result.level : 'warning';
      const severity: Severity = level === 'error' ? 'error' : level === 'note' ? 'info' : 'warning';
      const messageText = (result.message as { text?: unknown } | undefined)?.text;
      const locations = Array.isArray(result.locations) ? result.locations : [];
      const first = locations[0] as Record<string, unknown> | undefined;
      const physical = first?.physicalLocation as Record<string, unknown> | undefined;
      const artifact = physical?.artifactLocation as Record<string, unknown> | undefined;
      const region = physical?.region as Record<string, unknown> | undefined;
      const uri = typeof artifact?.uri === 'string' ? artifact.uri.replace(/^file:\/\//, '').replaceAll('%20', ' ') : undefined;
      findings.push(
        findingOf(input.adapterId, severity, `${String(result.ruleId ?? 'finding')}: ${String(messageText ?? '')}`, 'fix the finding stated by the tool', {
          file: uri === undefined ? undefined : input.rel(uri),
          line: typeof region?.startLine === 'number' ? region.startLine : undefined,
        }),
      );
    }
  }
  return {
    findings,
    metrics: { findings: findings.length },
    passed: input.status === 0 && !findings.some((finding) => finding.severity === 'error'),
  };
}

function parseStream(input: ParseInput): ParsedOutput {
  const findings: Finding[] = [];
  let pattern: RegExp;
  try {
    pattern = new RegExp(input.pattern ?? DEFAULT_STREAM_PATTERN);
  } catch (error) {
    return {
      findings: [findingOf(input.adapterId, 'error', `the adapter pattern is not a valid regular expression: ${(error as Error).message}`, `fix the pattern in ${CONFIG_FILENAME}`)],
      metrics: {},
      passed: false,
    };
  }
  const lines = `${input.stdout}\n${input.stderr}`.split(/\r?\n/);
  for (const line of lines) {
    if (line.trim() === '') continue;
    const match = pattern.exec(line);
    if (match === null) continue;
    const groups = match.groups ?? {};
    const file = groups.file;
    findings.push(
      findingOf(input.adapterId, 'error', groups.message ?? line, 'fix the finding stated by the tool', {
        file: file === undefined ? undefined : input.rel(file),
        line: groups.line === undefined ? undefined : Number(groups.line),
        column: groups.column === undefined ? undefined : Number(groups.column),
      }),
    );
  }
  return {
    findings,
    metrics: { findings: findings.length },
    passed: input.status === 0,
  };
}

function parseDesloppify(input: ParseInput): ParsedOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.stdout);
  } catch {
    return {
      findings: [findingOf(input.adapterId, 'error', 'desloppify status did not return JSON', 'run `desloppify status --json` by hand to see why')],
      metrics: {},
      passed: false,
    };
  }
  const record = asRecord(parsed);
  if (record === null) {
    return {
      findings: [findingOf(input.adapterId, 'error', 'desloppify status returned JSON that is not an object', 'run `desloppify status --json` by hand to see why')],
      metrics: {},
      passed: false,
    };
  }
  const score = Number(record.objective_score);
  const scans = Number(record.scan_count ?? 0);
  if (!Number.isFinite(score)) {
    return {
      findings: [findingOf(input.adapterId, 'error', 'desloppify reported no numeric objective score', 'run `desloppify scan` first, then `desloppify status --json`')],
      metrics: {},
      passed: false,
    };
  }
  const findings: Finding[] = [];
  if (scans < 1) {
    findings.push(
      findingOf(input.adapterId, 'warning', 'desloppify has no completed scan in this tree, so the score is a stale snapshot', 'run the scan gate before the score gate'),
    );
  }
  if (score < input.minScore) {
    findings.push(
      findingOf(input.adapterId, 'error', `desloppify objective score ${score.toFixed(1)} is below the ${input.minScore} floor`, 'raise the score, or re-baseline deliberately in the commit that accepts the debt'),
    );
  }
  return {
    findings,
    metrics: { objectiveScore: Math.round(score * 10) / 10, scans },
    passed: score >= input.minScore && scans >= 1,
  };
}

function parseExit(input: ParseInput): ParsedOutput {
  const findings: Finding[] = [];
  if (input.status !== 0) {
    const detail = truncate(input.stderr.trim() === '' ? input.stdout : input.stderr, 400);
    findings.push(
      findingOf(input.adapterId, 'error', detail === '' ? `exited with code ${String(input.status)}` : detail, 'run the command by hand; the adapter reports its exit code and last output'),
    );
  }
  return {
    findings,
    metrics: { exitCode: input.status ?? -1 },
    passed: input.status === 0,
  };
}

const SPECULAR_SEVERITY: Readonly<Record<string, Severity>> = {
  Critical: 'error',
  High: 'error',
  Medium: 'warning',
};

function specularLocation(entry: unknown, rel: (path: string) => string): {
  readonly file?: string | undefined;
  readonly line?: number | undefined;
} {
  if (typeof entry !== 'string') return {};
  const separator = entry.lastIndexOf(':');
  if (separator <= 0) return { file: rel(entry) };
  const path = entry.slice(0, separator);
  const line = Number(entry.slice(separator + 1));
  return {
    file: rel(path),
    line: Number.isInteger(line) && line > 0 ? line : undefined,
  };
}

function parseSpecularFindings(input: ParseInput): ParsedOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.stdout.trim() === '' ? '{}' : input.stdout);
  } catch {
    return {
      findings: [
        findingOf(input.adapterId, 'error', 'the findings artifact is not JSON', 'regenerate it with the tool that writes it, or remove the adapter'),
      ],
      metrics: {},
      passed: false,
    };
  }
  const record = asRecord(parsed);
  if (record === null) {
    return {
      findings: [
        findingOf(input.adapterId, 'error', 'the findings artifact is JSON but not an object', 'the artifact is an object with schema_version and findings'),
      ],
      metrics: {},
      passed: false,
    };
  }
  const schema = String(record.schema_version ?? '');
  if (schema !== '2') {
    return {
      findings: [
        findingOf(input.adapterId, 'warning', `findings artifact declares schema_version ${schema === '' ? '(none)' : schema}, and this parser reads 2`, 'upgrade the parser or refresh the artifact; a different schema is not silently coerced'),
      ],
      metrics: { schemaVersion: schema },
      passed: false,
    };
  }
  const raw = Array.isArray(record.findings) ? record.findings : [];
  const findings: Finding[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue;
    const finding = entry as Record<string, unknown>;
    const label = String(finding.severity ?? '');
    const severity: Severity = SPECULAR_SEVERITY[label] ?? 'info';
    const where = specularLocation((Array.isArray(finding.affected_code) ? finding.affected_code[0] : undefined), input.rel);
    const id = String(finding.id ?? 'finding');
    const title = String(finding.title ?? '');
    const invariant = typeof finding.invariant === 'string' ? `invariant ${finding.invariant} violated` : '';
    findings.push(
      findingOf(
        input.adapterId,
        severity,
        title === '' ? id : `${id}: ${title}`,
        invariant === '' ? 'the artifact names a counterexample; read it before arguing with it' : invariant,
        where,
      ),
    );
  }
  const complete = record.workflow_complete === true;
  if (!complete) {
    findings.push(
      findingOf(input.adapterId, 'warning', 'the workflow that writes this artifact did not record itself as complete, so the findings are partial', 'finish the run: a partial run scores nothing rather than scoring well'),
    );
  }
  return {
    findings,
    metrics: { findings: findings.length, workflowComplete: complete ? 1 : 0 },
    passed: complete && !findings.some((finding) => finding.severity === 'error'),
  };
}

export function parseOutput(input: ParseInput): ParsedOutput {
  if (input.mode === 'eslint-json') return parseEslintJson(input);
  if (input.mode === 'sarif') return parseSarif(input);
  if (input.mode === 'stream') return parseStream(input);
  if (input.mode === 'desloppify') return parseDesloppify(input);
  if (input.mode === 'specular-findings') return parseSpecularFindings(input);
  return parseExit(input);
}
