import { join } from 'node:path';
import { runEngine } from '../core/engine.ts';
import { readBaseline } from '../core/baseline.ts';
import { BASELINE_FILENAME, loadUserConfig, resolveConfig, resolveRoot } from '../core/config.ts';
import { presetAdapters } from '../core/adapters.ts';
import { ASSURANCE_LANES, configuredAdapterIds, evaluateAssurance } from '../core/assurance.ts';
import { evaluatePipeline } from '../core/pipeline.ts';
import { partitionFindings } from '../core/partition.ts';
import { allRules, rulesById } from '../core/registry.ts';
import type { Finding, ResolvedConfig, RunResult, Severity, UserConfig } from '../core/types.ts';

export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
}

export interface ToolResult {
  readonly text: string;
  readonly isError: boolean;
}

const PATH_PROPERTY = {
  type: 'string',
  description: 'Directory to inspect. Defaults to the working directory of the server process.',
} as const;

export const TOOL_SPECS: readonly ToolSpec[] = [
  {
    name: 'slop_check',
    description:
      'Run every rule and every detected adapter over a repository and return the verdict, the score, and the findings an agent has to fix. This is the full check, so it can take as long as the tools it runs.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROPERTY,
        rules: {
          type: 'array',
          items: { type: 'string' },
          description: 'Run only these rule ids, for example ["SB101","SB301"]. Omit to run them all.',
        },
        adapters: {
          type: 'boolean',
          description: 'Set false to run the built-in rules only. Faster, and it needs no external tool.',
        },
        minScore: {
          type: 'number',
          description: 'Override the score floor for this run. Omit to use the floor in the config.',
        },
        maxFindings: {
          type: 'number',
          description: 'How many findings to list. Defaults to 25; the count is always reported in full.',
        },
      },
      required: [],
    },
  },
  {
    name: 'slop_score',
    description:
      'Return the score and the verdict in one line, using the built-in rules only. Cheapest way to answer "is this tree clean".',
    inputSchema: { type: 'object', properties: { path: PATH_PROPERTY }, required: [] },
  },
  {
    name: 'slop_rules',
    description: 'List the built-in rules with their class, weight and default severity, so an agent can pick the right id.',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'slop_explain',
    description: 'Explain one rule: what it detects, why it exists, how to fix it, and its options.',
    inputSchema: {
      type: 'object',
      properties: { rule: { type: 'string', description: 'Rule id, for example SB301.' } },
      required: ['rule'],
    },
  },
  {
    name: 'slop_assurance',
    description:
      'Report the seven deep-risk lanes: which are backed by evidence, which are waived, which are carried as debt, and which are unanswered. An unanswered lane fails the run.',
    inputSchema: { type: 'object', properties: { path: PATH_PROPERTY }, required: [] },
  },
  {
    name: 'slop_pipeline',
    description:
      'Report the fourteen pipeline capabilities an agent sets up, such as tooling, contract, webui, fuzz and mutation: which are proven, scaffolded, missing, broken, waived or carried as debt, and the artifact each one needs. Set runChecks to also run the declared check commands, which can take minutes.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROPERTY,
        runChecks: {
          type: 'boolean',
          description: 'Run each declared check command. Slower: a mutation run or a model check can take minutes.',
        },
      },
      required: [],
    },
  },
];

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function asRuleFilter(value: unknown): readonly string[] | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) return null;
  const ids = value.filter((entry): entry is string => typeof entry === 'string').map((entry) => entry.trim().toUpperCase());
  return ids.length === 0 ? null : ids;
}

interface Loaded {
  readonly root: string;
  readonly config: ResolvedConfig;
}

function load(args: Readonly<Record<string, unknown>>): Loaded {
  const root = resolveRoot(asString(args.path) ?? undefined);
  const user: UserConfig = loadUserConfig(null, root).config;
  const withAdapters: UserConfig = user.adapters === undefined ? { ...user, adapters: presetAdapters() } : user;
  const minScore = typeof args.minScore === 'number' ? args.minScore : null;
  return { root, config: resolveConfig(withAdapters, root, { minScore }) };
}

async function runScan(args: Readonly<Record<string, unknown>>): Promise<RunResult> {
  const { root, config } = load(args);
  const engine = await runEngine({
    root,
    config,
    baseline: readBaseline(join(root, BASELINE_FILENAME)),
    gateFilter: null,
    ruleFilter: asRuleFilter(args.rules),
    noAdapters: args.adapters === false,
    noNative: false,
    strict: false,
    log: () => undefined,
  });
  return engine.result;
}

function placeOf(finding: Finding): string {
  if (finding.file === undefined) return '';
  return finding.line === undefined ? finding.file : `${finding.file}:${finding.line}`;
}

function countBy(findings: readonly Finding[], severity: Severity): number {
  return findings.filter((finding) => finding.severity === severity).length;
}

function groupByRule(findings: readonly Finding[]): ReadonlyMap<string, readonly Finding[]> {
  const grouped = new Map<string, Finding[]>();
  for (const finding of findings) {
    const list = grouped.get(finding.rule) ?? [];
    list.push(finding);
    grouped.set(finding.rule, list);
  }
  return grouped;
}

function header(result: RunResult): readonly string[] {
  const ceiling = result.minScore;
  const baseline = result.baselineScore === null ? 'none' : result.baselineScore.toFixed(1);
  return [
    `verdict ${result.verdict.toUpperCase()} · score ${result.score.toFixed(1)} / 100 · floor ${ceiling} · baseline ${baseline}`,
    `${result.fileCount} files in scope · ${countBy(result.findings, 'error')} error · ${countBy(result.findings, 'warning')} warning · ${countBy(result.findings, 'info')} info`,
  ];
}

function renderFindings(result: RunResult, maxFindings: number): readonly string[] {
  const partition = partitionFindings(result.findings, null);
  const blocking = partition.fresh.filter((finding) => finding.severity !== 'info');
  if (blocking.length === 0) return ['no blocking finding'];
  const lines: string[] = [];
  let shown = 0;
  for (const [ruleId, findings] of groupByRule(blocking)) {
    const rule = rulesById.get(ruleId);
    const title = rule === undefined ? '' : ` ${rule.title}`;
    lines.push(`${ruleId}${title} (${findings.length})`);
    for (const finding of findings) {
      if (shown >= maxFindings) break;
      const place = placeOf(finding);
      lines.push(`  ${place === '' ? '' : `${place} `}${finding.message}`);
      shown += 1;
    }
    if (rule !== undefined) lines.push(`  fix: ${rule.fix}`);
  }
  if (blocking.length > shown) lines.push(`${blocking.length - shown} more finding(s) not listed`);
  return lines;
}

function renderCheck(result: RunResult, maxFindings: number): string {
  const lines: string[] = [...header(result)];
  lines.push('');
  lines.push(...renderFindings(result, maxFindings));
  if (result.ratchet.length > 0) {
    lines.push('');
    lines.push('regressions against the baseline');
    for (const violation of result.ratchet) lines.push(`  ${violation.message}`);
  }
  if (result.unverified.length > 0) {
    lines.push('');
    lines.push('not checked');
    for (const entry of result.unverified) lines.push(`  ${entry}`);
  }
  return lines.join('\n');
}

function renderScore(result: RunResult): string {
  const baseline = result.baselineScore === null ? 'none' : result.baselineScore.toFixed(1);
  return `score ${result.score.toFixed(1)} / 100 · verdict ${result.verdict} · floor ${result.minScore} · baseline ${baseline}`;
}

function renderRules(): string {
  const lines = ['id    class           weight  severity  title'];
  for (const rule of allRules()) {
    lines.push(
      `${rule.id.padEnd(5)} ${rule.class.padEnd(14)} ${String(rule.weight).padEnd(6)} ${rule.severity.padEnd(9)} ${rule.title}`,
    );
  }
  lines.push(`${allRules().length} rules`);
  return lines.join('\n');
}

function renderExplain(id: string): string {
  const rule = rulesById.get(id.toUpperCase());
  if (rule === undefined) return `no rule ${id.toUpperCase()}. Use slop_rules for the list.`;
  const lines = [
    `${rule.id}  ${rule.title}`,
    `${rule.category} · ${rule.class} · weight ${rule.weight} · default severity ${rule.severity}`,
    '',
    rule.summary,
    '',
    'why it exists',
    rule.why,
    '',
    'how to fix it',
    rule.fix,
  ];
  if (rule.options.length > 0) {
    lines.push('', 'options');
    for (const option of rule.options) {
      lines.push(`  ${option.name} (${option.type}, default ${JSON.stringify(option.default)}): ${option.doc}`);
    }
  }
  return lines.join('\n');
}

function renderAssurance(root: string, config: ResolvedConfig): string {
  const report = evaluateAssurance(root, config.assurance, configuredAdapterIds(config.adapters));
  const lines: string[] = [];
  for (const lane of ASSURANCE_LANES) {
    const entry = config.assurance[lane];
    if (entry === undefined) {
      lines.push(`${lane.padEnd(10)} missing   not classified`);
      continue;
    }
    if (entry.kind === 'satisfied') {
      const label = report.satisfied.includes(lane) ? 'evidence' : 'stale';
      lines.push(`${lane.padEnd(10)} ${label.padEnd(9)} ${entry.evidence.join(', ')}`);
      continue;
    }
    lines.push(`${lane.padEnd(10)} ${entry.kind.padEnd(9)} ${entry.reason}`);
  }
  lines.push('');
  lines.push(
    `${report.satisfied.length} with evidence · ${report.stale.length} stale · ${report.waived.length} waived · ${report.debt.length} as debt · ${report.missing.length} missing`,
  );
  for (const violation of report.violations) lines.push(`fail: ${violation.message}`);
  return lines.join('\n');
}

function renderPipeline(root: string, config: ResolvedConfig, runChecks: boolean): string {
  const report = evaluatePipeline(root, config.pipeline, { runChecks });
  const lines: string[] = [];
  for (const row of report.rows) lines.push(`${row.id.padEnd(12)} ${row.status.padEnd(11)} ${row.detail}`);
  lines.push('');
  const required = config.pipeline.required;
  const proven = report.rows.filter((row) => row.status === 'proven').length;
  lines.push(
    `${proven} proven · ${report.violations.length} problem(s) among the ${required.length} required`,
  );
  if (!runChecks) lines.push('the check commands did not run in this call: pass runChecks to run them');
  for (const violation of report.violations) lines.push(`fail: ${violation.message}`);
  return lines.join('\n');
}

export async function callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<ToolResult> {
  if (name === 'slop_rules') return { text: renderRules(), isError: false };
  if (name === 'slop_explain') {
    const rule = asString(args.rule);
    if (rule === null) return { text: 'slop_explain needs a rule id, for example SB301.', isError: true };
    return { text: renderExplain(rule), isError: false };
  }
  if (name === 'slop_assurance') {
    const { root, config } = load(args);
    return { text: renderAssurance(root, config), isError: false };
  }
  if (name === 'slop_pipeline') {
    const { root, config } = load(args);
    return { text: renderPipeline(root, config, args.runChecks === true), isError: false };
  }
  const result = await runScan(args);
  if (name === 'slop_score') return { text: renderScore(result), isError: false };
  if (name === 'slop_check') {
    const max = typeof args.maxFindings === 'number' && args.maxFindings > 0 ? Math.floor(args.maxFindings) : 25;
    return { text: renderCheck(result, max), isError: false };
  }
  return { text: `unknown tool ${name}`, isError: true };
}

export function isKnownTool(name: string): boolean {
  return TOOL_SPECS.some((tool) => tool.name === name);
}

export function toolWebsite(): string {
  return 'https://cyber.merovea.tech';
}
