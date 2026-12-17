import { readFileSync } from 'node:fs';
import { Matcher } from './glob.ts';
import { CONFIG_FILENAMES, MANIFEST_FILENAME } from './literals.ts';
import { runExec } from './exec.ts';
import { scanSource } from './lex.ts';
import { toPercent, weightedMean } from './score.ts';
import { decideVerdict } from './verdict.ts';
import { languageOf, walk } from './walk.ts';
import { resolveDialect } from './dialects.ts';
import { emptyBaseline, evaluateRatchet, staleExemptionViolations } from './baseline.ts';
import { uncoveredScopeViolations } from './integrity.ts';
import { evaluatePipeline } from './pipeline.ts';
import { createNativeGate, NATIVE_GATE_ID } from '../gates/native.ts';
import { createAdapterGate } from '../gates/adapter.ts';
import type {
  AdapterSkip,
  AdapterTier,
  Baseline,
  ExecRequest,
  Finding,
  Gate,
  GateResult,
  ImportedScan,
  RatchetViolation,
  ResolvedConfig,
  RuleOptions,
  RunContext,
  RunResult,
  SourceFile,
  RuleUserConfig,
} from './types.ts';
import { allRules, ruleOptionsFor, rulesById } from './registry.ts';
import '../rules/index.ts';

const CONFIG_NAMES: ReadonlySet<string> = new Set([MANIFEST_FILENAME, ...CONFIG_FILENAMES]);

export interface EngineOptions {
  readonly root: string;
  readonly config: ResolvedConfig;
  readonly baseline: Baseline | null;
  readonly gateFilter: readonly string[] | null;
  readonly ruleFilter: readonly string[] | null;
  readonly noAdapters: boolean;
  readonly noNative: boolean;
  readonly strict: boolean;
  readonly tier?: AdapterTier | undefined;
  readonly log: (line: string) => void;
}

export interface EngineResult {
  readonly result: RunResult;
  readonly files: readonly SourceFile[];
}

function isConfigFile(path: string): boolean {
  const name = path.split('/').pop() ?? path;
  if (CONFIG_NAMES.has(name)) return true;
  if (name.startsWith('.')) return true;
  return /\.(config|conf|rc)\.(ts|js|mjs|cjs|json|ya?ml)$/.test(name) || name.endsWith('.json') || name.endsWith('.toml') || name.endsWith('.yml') || name.endsWith('.yaml');
}

export const MAX_SCANNED_BYTES = 4 * 1024 * 1024;

export function gatherFiles(root: string, config: ResolvedConfig): { readonly files: SourceFile[]; readonly cache: Map<string, string> } {
  const walked = walk({ root, ignore: config.ignore });
  const scopeMatcher = new Matcher(config.sources);
  const testMatcher = new Matcher(config.tests);
  const docMatcher = new Matcher(config.docs);
  const files: SourceFile[] = [];
  const cache = new Map<string, string>();
  for (const entry of walked.entries) {
    const language = languageOf(entry.path);
    const dialect = resolveDialect(entry.path, language, config.dialects);
    let text = '';
    if (entry.bytes <= MAX_SCANNED_BYTES) {
      try {
        text = readFileSync(entry.abs, 'utf8');
      } catch {
        text = '';
      }
    }
    cache.set(entry.path, text);
    const lines = text === '' ? 0 : text.split('\n').length;
    files.push({
      path: entry.path,
      abs: entry.abs,
      language,
      dialect,
      inScope: scopeMatcher.matchWithAncestors(entry.path),
      isTest: testMatcher.matchWithAncestors(entry.path),
      isDoc: docMatcher.matchWithAncestors(entry.path),
      isConfig: isConfigFile(entry.path),
      lines,
      bytes: entry.bytes,
    });
  }
  return { files, cache };
}

function allRuleIds(): readonly string[] {
  return allRules().map((rule) => rule.id);
}

function applyRuleFilter(config: ResolvedConfig, ruleFilter: readonly string[] | null): ResolvedConfig {
  if (ruleFilter === null || ruleFilter.length === 0) return config;
  const selected = new Set(ruleFilter.map((id) => id.trim().toUpperCase()));
  const rules: Record<string, RuleUserConfig> = { ...config.rules };
  for (const rule of allRuleIds()) {
    rules[rule] = { ...(rules[rule] ?? {}), enabled: selected.has(rule) };
  }
  return { ...config, rules, explicitRuleIds: [...selected] };
}

function buildContext(options: EngineOptions, files: readonly SourceFile[], cache: Map<string, string>): RunContext {
  const scanCache = new Map<string, ImportedScan>();
  const lineCache = new Map<string, readonly string[]>();
  const config = options.config;
  return {
    root: options.root,
    files,
    config,
    baseline: options.baseline,
    rule: (id: string) => rulesById.get(id),
    ruleOptions: (id: string): RuleOptions => {
      const rule = rulesById.get(id);
      return rule === undefined ? {} : ruleOptionsFor(rule, config);
    },
    read: (file: SourceFile) => cache.get(file.path) ?? '',
    scan: (file: SourceFile) => {
      const cached = scanCache.get(file.path);
      if (cached !== undefined) return cached;
      const text = cache.get(file.path) ?? '';
      const scanned = scanSource(text, file.language, file.dialect);
      scanCache.set(file.path, scanned);
      return scanned;
    },
    codeLines: (file: SourceFile) => {
      const cached = lineCache.get(file.path);
      if (cached !== undefined) return cached;
      const text = cache.get(file.path) ?? '';
      const lines = text.split(/\r\n|\r|\n/);
      lineCache.set(file.path, lines);
      return lines;
    },
    exec: (request: ExecRequest) => runExec(request, options.root),
    rel: (abs: string) => abs.replaceAll('\\', '/').replace(`${options.root.replaceAll('\\', '/')}/`, ''),
    log: options.log,
  };
}

function buildGates(options: EngineOptions): readonly Gate[] {
  const gates: Gate[] = [];
  const nativeGate = createNativeGate();
  if (!options.noNative) {
    const override = options.config.gates[NATIVE_GATE_ID];
    gates.push({
      ...nativeGate,
      weight: override?.weight ?? nativeGate.weight,
      blocking: override?.blocking ?? nativeGate.blocking,
      enabled: override?.enabled === undefined || override.enabled === 'auto' ? true : override.enabled,
    });
  }
  if (!options.noAdapters) {
    const tier = options.tier ?? 'fast';
    for (const adapter of options.config.adapters) {
      if (adapter.tier === 'deep' && tier !== 'deep') {
        gates.push({
          id: adapter.id,
          title: adapter.title,
          kind: 'adapter',
          weight: adapter.weight,
          blocking: adapter.blocking,
          enabled: adapter.enabled,
          note: 'deep tier',
          run: () => ({
            status: 'skip',
            score: 1,
            note: 'a deep check: minutes to hours, so it belongs in a nightly run. Use --tier deep.',
            metrics: {},
          }),
        });
        continue;
      }
      gates.push(
        createAdapterGate({
          adapter,
          override: options.config.gates[adapter.id],
        }),
      );
    }
  }
  if (options.gateFilter === null) return gates.filter((gate) => gate.enabled);
  const selected = new Set(options.gateFilter);
  return gates.filter((gate) => selected.has(gate.id));
}

async function runGate(gate: Gate, ctx: RunContext): Promise<GateResult> {
  const started = performance.now();
  try {
    const outcome = await gate.run(ctx);
    return {
      id: gate.id,
      title: gate.title,
      kind: gate.kind,
      status: outcome.status,
      weight: gate.weight,
      score: outcome.score,
      blocking: gate.blocking,
      findings: outcome.findings ?? [],
      metrics: outcome.metrics ?? {},
      durationMs: Math.round(performance.now() - started),
      note: outcome.note ?? gate.note,
      parts: outcome.parts ?? [],
      exemptionHits: outcome.exemptionHits ?? [],
    };
  } catch (error) {
    return {
      id: gate.id,
      title: gate.title,
      kind: gate.kind,
      status: 'error',
      weight: gate.weight,
      score: 0,
      blocking: gate.blocking,
      findings: [
        {
          rule: gate.kind === 'native' ? gate.id : `adapter:${gate.id}`,
          severity: 'error',
          message: `gate crashed: ${(error as Error).message}`,
          hint: 'this is a SlopBuster bug or a broken gate; run with --verbose for the stack',
        },
      ],
      metrics: {},
      durationMs: Math.round(performance.now() - started),
      note: gate.note,
      parts: [],
    };
  }
}

async function scopeScoresFor(
  options: EngineOptions,
  files: readonly SourceFile[],
  cache: Map<string, string>,
): Promise<Readonly<Record<string, number>>> {
  if (options.config.scopes.length === 0) return {};
  const scores: Record<string, number> = {};
  const nativeGate = createNativeGate();
  for (const scope of options.config.scopes) {
    const scoped = files.map((file) => ({
      ...file,
      inScope: file.inScope && (file.path === scope.path || file.path.startsWith(`${scope.path}/`)),
    }));
    if (scoped.every((file) => !file.inScope)) {
      scores[scope.path] = -1;
      continue;
    }
    const scopeConfig: ResolvedConfig = { ...options.config, gates: {} };
    const ctx = buildContext({ ...options, config: scopeConfig }, scoped, cache);
    const outcome = await nativeGate.run(ctx);
    scores[scope.path] = toPercent(outcome.score);
  }
  return scores;
}

function scopeFloorViolations(
  options: EngineOptions,
  scores: Readonly<Record<string, number>>,
  baseline: Baseline | null,
): readonly RatchetViolation[] {
  const violations: RatchetViolation[] = [];
  for (const scope of options.config.scopes) {
    const score = scores[scope.path];
    if (score === undefined || score < 0) {
      violations.push({
        kind: 'floor',
        rule: '<scope>',
        file: scope.path,
        severity: 'error',
        message: `scope ${scope.path} declares a floor but matches no source file`,
      });
      continue;
    }
    const recorded = baseline?.scopes[scope.path] ?? 0;
    const floor = Math.max(scope.minScore ?? options.config.minScore, recorded);
    if (score < floor) {
      violations.push({
        kind: 'floor',
        rule: '<scope>',
        file: scope.path,
        severity: 'error',
        message: `scope ${scope.path} scores ${score.toFixed(1)}, below its ${floor} floor`,
      });
    }
  }
  return violations;
}

function collectedFindings(results: readonly GateResult[]): readonly Finding[] {
  const findings: Finding[] = [];
  for (const result of results) findings.push(...result.findings);
  return findings;
}

function skippedAdapters(results: readonly GateResult[]): readonly AdapterSkip[] {
  return results
    .filter((result) => result.status === 'skip')
    .map((result) => ({ id: result.id, title: result.title, reason: result.note ?? 'not detected' }));
}

function withScopeMetrics(
  results: readonly GateResult[],
  scopes: Readonly<Record<string, number>>,
): readonly GateResult[] {
  if (Object.keys(scopes).length === 0) return results;
  const serialized = JSON.stringify(scopes);
  return results.map((result) => ({ ...result, metrics: { ...result.metrics, scopes: serialized } }));
}

function coverageGapOf(results: readonly GateResult[]): readonly string[] {
  const native = results.find((result) => result.id === NATIVE_GATE_ID);
  if (native === undefined || native.status === 'error') return [];
  const files = native.metrics.unscannedCodeFiles;
  if (typeof files !== 'number' || files === 0) return [];
  const extensions = native.metrics.unscannedExtensions;
  return [`built-in rules skipped ${files} file(s) in ${String(extensions)}; declare those extensions under "dialects" to scan them`];
}

interface RatchetInput {
  readonly options: EngineOptions;
  readonly config: ResolvedConfig;
  readonly scored: RunResult;
  readonly scopes: Readonly<Record<string, number>>;
  readonly results: readonly GateResult[];
}

function ratchetViolations(input: RatchetInput): readonly RatchetViolation[] {
  const { options, config, scored, scopes, results } = input;
  const enforced = options.baseline ?? emptyBaseline(config.minScore);
  const violations: RatchetViolation[] = [...evaluateRatchet(scored, enforced, config)];
  violations.push(...scopeFloorViolations({ ...options, config }, scopes, options.baseline));
  const nativeRan = results.some((result) => result.kind === 'native' && result.status !== 'skip');
  if (nativeRan && options.ruleFilter === null) {
    violations.push(
      ...staleExemptionViolations(options.baseline, new Set(results.flatMap((result) => result.exemptionHits ?? []))),
    );
  }
  violations.push(...uncoveredScopeViolations(config.scopes, scopes));
  violations.push(
    ...evaluatePipeline(config.root, config.pipeline, { runChecks: options.tier === 'deep' }).violations,
  );
  return violations;
}

export async function runEngine(options: EngineOptions): Promise<EngineResult> {
  const started = performance.now();
  const config = applyRuleFilter(options.config, options.ruleFilter);
  const built = gatherFiles(options.root, config);
  const ctx = buildContext({ ...options, config }, built.files, built.cache);
  const gates = buildGates({ ...options, config });

  const results: GateResult[] = [];
  for (const gate of gates) {
    options.log(`running ${gate.id}`);
    results.push(await runGate(gate, ctx));
  }

  const findings = collectedFindings(results);
  const score = toPercent(
    weightedMean(
      results
        .filter((result) => result.status !== 'skip')
        .map((result) => ({ score: result.score, weight: result.weight })),
    ),
  );
  const adaptersSkipped = skippedAdapters(results);
  const scopes = await scopeScoresFor({ ...options, config }, built.files, built.cache);

  const scored: RunResult = {
    configVersion: config.version,
    root: options.root,
    verdict: 'pass',
    score,
    minScore: config.minScore,
    baselineScore: options.baseline === null ? null : options.baseline.score,
    tolerance: config.tolerance,
    gates: results,
    findings,
    ratchet: [],
    reasons: [],
    fileCount: built.files.filter((file) => file.inScope).length,
    durationMs: Math.round(performance.now() - started),
    adaptersSkipped,
    unverified: [],
  };

  const ratchet = ratchetViolations({ options, config, scored, scopes, results });

  const decided = decideVerdict({
    results,
    findings,
    ratchet,
    score,
    minScore: config.minScore,
    strict: options.strict,
    adaptersSkipped,
    noAdapters: options.noAdapters,
    adapterCount: config.adapters.length,
    noNative: options.noNative,
    nativeGateId: NATIVE_GATE_ID,
  });

  return {
    files: built.files,
    result: {
      ...scored,
      verdict: decided.verdict,
      ratchet,
      reasons: decided.reasons,
      unverified: [...coverageGapOf(results), ...decided.unverified],
      durationMs: Math.round(performance.now() - started),
      gates: withScopeMetrics(results, scopes),
    },
  };
}
