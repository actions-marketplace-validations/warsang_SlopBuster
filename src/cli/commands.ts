import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { ConfigError, EXIT, UsageError } from '../core/errors.ts';
import { BASELINE_FILENAME, CONFIG_FILENAME, loadUserConfig, resolveConfig, resolveRoot } from '../core/config.ts';
import { presetAdapters, scaffoldAdapters } from '../core/adapters.ts';
import { runEngine } from '../core/engine.ts';
import { buildBaseline, pruneBaseline, readBaseline, serializeBaseline } from '../core/baseline.ts';
import { partitionFindings } from '../core/partition.ts';
import { evaluatePipeline, PIPELINE_CAPABILITIES } from '../core/pipeline.ts';
import { allRules, rulesById } from '../core/registry.ts';
import { renderJson, renderMarkdown, renderSarif } from '../report/formats.ts';
import { renderSweep } from '../report/sweep.ts';
import { renderText } from '../report/text.ts';
import { painter } from '../report/style.ts';
import { adapterReadiness } from '../gates/adapter.ts';
import { readUpstreamManifest, verifyUpstreams } from '../core/upstreams.ts';
import { runExec } from '../core/exec.ts';
import { evaluatePullRequest } from '../core/mergegate.ts';
import { ASSURANCE_LANES, configuredAdapterIds, evaluateAssurance } from '../core/assurance.ts';
import { sweepTree } from '../core/sweep.ts';
import type { PullRequestView } from '../core/mergegate.ts';
import type { CliOptions, Finding, ResolvedConfig, RunResult, UserConfig } from '../core/types.ts';
import {
  AGENT_SNIPPET,
  BRIEF_TEMPLATE_FOOTER,
  BRIEF_TEMPLATE_HEADER,
  WORKFLOW_SCAFFOLD,
  configScaffold,
} from './scaffold.ts';
import { toolVersion } from './version.ts';

export interface LoadedContext {
  readonly root: string;
  readonly user: UserConfig;
  readonly configPath: string | null;
  readonly baselinePath: string;
}

export function loadContext(options: CliOptions): LoadedContext {
  const root = resolveRoot(options.targets[0]);
  const loaded = loadUserConfig(options.configPath, root);
  const baselinePath =
    options.baselinePath === null ? join(root, BASELINE_FILENAME) : resolve(root, options.baselinePath);
  return { root, user: loaded.config, configPath: loaded.path, baselinePath };
}

export function userWithDefaults(user: UserConfig): UserConfig {
  return user.adapters === undefined ? { ...user, adapters: presetAdapters() } : user;
}

export function resolvedFor(options: CliOptions, context: LoadedContext): ResolvedConfig {
  return resolveConfig(userWithDefaults(context.user), context.root, { minScore: options.minScore });
}

async function run(options: CliOptions, context: LoadedContext, config: ResolvedConfig, baseline: ReturnType<typeof readBaseline>): Promise<RunResult> {
  const engine = await runEngine({
    root: context.root,
    config,
    baseline,
    gateFilter: options.gates,
    ruleFilter: options.rules,
    noAdapters: options.noAdapters,
    noNative: options.noNative,
    strict: options.strict,
    tier: options.tier,
    log: (line) => {
      if (!options.quiet && options.verbose) process.stderr.write(`${line}\n`);
    },
  });
  return engine.result;
}

function emit(result: RunResult, options: CliOptions, baseline: ReturnType<typeof readBaseline>): void {
  const partition = partitionFindings(result.findings, baseline);
  const text =
    options.format === 'json'
      ? renderJson(result, partition, toolVersion())
      : options.format === 'sarif'
        ? renderSarif(result, toolVersion())
        : options.format === 'markdown'
          ? renderMarkdown(result, partition)
          : renderText(result, {
              verbose: options.verbose,
              color: options.color,
              version: toolVersion(),
              partition,
            });
  if (options.write) {
    writeFileSync(join(result.root, 'slopbuster.md'), `${text}\n`, 'utf8');
    if (!options.quiet) process.stdout.write('wrote slopbuster.md\n');
  }
  process.stdout.write(`${text}\n`);
}

export async function runCheck(options: CliOptions, writeBaseline: boolean): Promise<number> {
  const context = loadContext(options);
  const config = resolvedFor(options, context);
  const existing = readBaseline(context.baselinePath);
  const result = await run(options, context, config, existing);

  if (writeBaseline) return persistBaseline(options, context, config, result, existing);

  emit(result, options, existing);
  return result.verdict === 'fail' ? EXIT.gateFailed : EXIT.ok;
}

function persistBaseline(
  options: CliOptions,
  context: LoadedContext,
  config: ResolvedConfig,
  result: RunResult,
  existing: ReturnType<typeof readBaseline>,
): number {
  const paint = painter(options.color);
  if (options.baselineMode === 'prune') {
    if (existing === null) {
      throw new ConfigError(`${context.baselinePath} does not exist, so there is nothing to prune`);
    }
    const pruned = pruneBaseline(existing, result);
    writeFileSync(context.baselinePath, serializeBaseline(pruned.baseline, config), 'utf8');
    process.stdout.write(
      `${paint.green('pruned')} ${pruned.removed.length} stale ledger entr${pruned.removed.length === 1 ? 'y' : 'ies'}\n`,
    );
    for (const entry of pruned.removed) process.stdout.write(`  ${entry}\n`);
    return EXIT.ok;
  }
  const next = buildBaseline(result, existing, config);
  writeFileSync(context.baselinePath, serializeBaseline(next, config), 'utf8');
  const entries = Object.values(next.ledger).reduce((sum, files) => sum + Object.keys(files).length, 0);
  process.stdout.write(
    `${paint.green('wrote')} ${BASELINE_FILENAME}: score ${next.score.toFixed(1)}, floor ${next.minScore}, ${entries} ledger file(s)\n`,
  );
  process.stdout.write(paint.dim('a merge must not lower this score; raise the floor as you pay the debt down\n'));
  return EXIT.ok;
}

export function runInit(options: CliOptions): number {
  const root = resolveRoot(options.targets[0]);
  const paint = painter(options.color);
  const created: string[] = [];
  const kept: string[] = [];
  const configPath = join(root, CONFIG_FILENAME);
  if (existsSync(configPath)) {
    kept.push(CONFIG_FILENAME);
  } else {
    writeFileSync(configPath, configScaffold(scaffoldAdapters(), options.minScore ?? 90), 'utf8');
    created.push(CONFIG_FILENAME);
  }
  const workflowDirectory = join(root, '.github', 'workflows');
  const workflowPath = join(workflowDirectory, 'slopbuster.yml');
  if (existsSync(workflowPath)) {
    kept.push('.github/workflows/slopbuster.yml');
  } else {
    mkdirSync(workflowDirectory, { recursive: true });
    writeFileSync(workflowPath, WORKFLOW_SCAFFOLD, 'utf8');
    created.push('.github/workflows/slopbuster.yml');
  }
  mkdirSync(join(root, '.slopbuster'), { recursive: true });
  writeFileSync(join(root, '.slopbuster', 'AGENTS.snippet.md'), AGENT_SNIPPET, 'utf8');
  created.push('.slopbuster/AGENTS.snippet.md');
  const agentsPath = join(root, 'AGENTS.md');
  if (existsSync(agentsPath)) {
    kept.push('AGENTS.md (append .slopbuster/AGENTS.snippet.md yourself)');
  } else {
    writeFileSync(agentsPath, `# Agent rules\n\n${AGENT_SNIPPET}`, 'utf8');
    created.push('AGENTS.md');
  }
  for (const entry of created) process.stdout.write(`  ${paint.green('created')} ${entry}\n`);
  for (const entry of kept) process.stdout.write(`  ${paint.dim('kept   ')} ${entry}\n`);
  process.stdout.write(
    `\nnext: ${paint.bold('slopbuster setup')} to install the toolchain this config declares (pick the ecosystems),
` +
      `then ${paint.bold('slopbuster baseline')} to record the current state, then ${paint.bold('slopbuster check')}\n`,
  );
  return EXIT.ok;
}

export function runRules(options: CliOptions): number {
  const paint = painter(options.color);
  const context = loadContext(options);
  const config = resolvedFor(options, context);
  const rules = allRules();
  const width = Math.max(...rules.map((rule) => rule.id.length), 5);
  process.stdout.write(
    `${'id'.padEnd(width)}  ${'class'.padEnd(14)} ${'weight'.padEnd(6)} ${'sev'.padEnd(7)} state title\n`,
  );
  for (const rule of rules) {
    const enabled = config.rules[rule.id]?.enabled ?? true;
    const mark = enabled ? paint.green('on ') : paint.dim('off');
    process.stdout.write(
      `${rule.id.padEnd(width)}  ${rule.class.padEnd(14)} ${String(rule.weight).padEnd(6)} ${rule.severity.padEnd(7)} ${mark}   ${rule.title}\n`,
    );
  }
  const disabled = rules.filter((rule) => (config.rules[rule.id]?.enabled ?? true) === false).length;
  process.stdout.write(`\n${rules.length} rules, ${rules.length - disabled} enabled, ${disabled} disabled by config\n`);
  return EXIT.ok;
}

export function runExplain(options: CliOptions): number {
  const id = (options.targets[0] ?? '').toUpperCase();
  if (id === '') throw new UsageError('explain needs a rule id, for example: slopbuster explain SB301');
  const rule = rulesById.get(id);
  if (rule === undefined) throw new UsageError(`no rule ${id}`, 'run `slopbuster rules` for the list');
  const paint = painter(options.color);
  process.stdout.write(`${paint.bold(`${rule.id}  ${rule.title}`)}\n`);
  process.stdout.write(
    `${paint.dim(`${rule.category} · ${rule.class} · weight ${rule.weight} · default severity ${rule.severity}`)}\n\n`,
  );
  process.stdout.write(`${rule.summary}\n\n`);
  process.stdout.write(`${paint.bold('Why it exists')}\n${rule.why}\n\n`);
  process.stdout.write(`${paint.bold('How to fix it')}\n${rule.fix}\n`);
  if (rule.options.length > 0) {
    process.stdout.write(`\n${paint.bold('Options')}\n`);
    for (const option of rule.options) {
      process.stdout.write(
        `  ${option.name}  (${option.type}, default ${JSON.stringify(option.default)})\n    ${option.doc}\n`,
      );
    }
  }
  return EXIT.ok;
}

export async function runDoctor(options: CliOptions): Promise<number> {
  const context = loadContext(options);
  const config = resolvedFor(options, context);
  const paint = painter(options.color);
  process.stdout.write(`${paint.bold('SlopBuster doctor')} ${toolVersion()}\n\n`);
  process.stdout.write(`node            ${process.version} (${process.platform}/${process.arch})\n`);
  process.stdout.write(`root            ${context.root}\n`);
  process.stdout.write(
    `config          ${context.configPath ?? paint.yellow('none found, defaults in use')}\n`,
  );
  process.stdout.write(
    `baseline        ${existsSync(context.baselinePath) ? context.baselinePath : paint.yellow('not recorded yet')}\n`,
  );
  process.stdout.write(`min score       ${config.minScore}\n\n`);

  const probe = await runEngine({
    root: context.root,
    config: { ...config, adapters: [] },
    baseline: null,
    gateFilter: ['slop'],
    ruleFilter: null,
    noAdapters: true,
    noNative: false,
    strict: false,
    log: () => undefined,
  });
  process.stdout.write(`${paint.bold('adapters')}\n`);
  const width = Math.max(10, ...config.adapters.map((adapter) => adapter.id.length));
  const readiness = adapterReadiness(context.root, probe.files, config);
  for (const adapter of config.adapters) {
    const entry = readiness.get(adapter.id);
    const state = entry?.state ?? 'skipped';
    const mark =
      state === 'skipped'
        ? paint.yellow('skipped')
        : state === 'ready'
          ? paint.green('ready  ')
          : paint.yellow('marker ');
    process.stdout.write(`  ${mark} ${adapter.id.padEnd(width)}  ${entry?.reason ?? ''}\n`);
  }
  const enabledRules = allRules().filter((rule) => (config.rules[rule.id]?.enabled ?? true) !== false);
  process.stdout.write(`\n${paint.bold('rules')}  ${enabledRules.length} enabled of ${allRules().length}\n`);
  process.stdout.write(`${paint.bold('files')}  ${probe.files.filter((file) => file.inScope).length} in scope\n`);
  const required = options.requireReady;
  if (required === null || required.length === 0) return EXIT.ok;
  const notReady = required.filter((id) => readiness.get(id)?.state !== 'ready');
  if (notReady.length === 0) {
    process.stdout.write(`\nrequired adapters ready: ${required.join(', ')}\n`);
    return EXIT.ok;
  }
  for (const id of notReady) {
    const state = readiness.get(id)?.state;
    process.stderr.write(
      `error: ${id} is ${state === undefined ? 'not configured' : state}, and --require needs it ready\n`,
    );
  }
  return EXIT.gateFailed;
}

export function runSweep(options: CliOptions): number {
  if (options.format !== 'text' && options.format !== 'json') {
    throw new UsageError(
      `sweep has no ${options.format} format`,
      'the sweep answers as text or json; --format sarif and --format markdown belong to check',
    );
  }
  const context = loadContext(options);
  const config = resolvedFor(options, context);
  const report = sweepTree(context.root, config);
  if (options.format === 'json') {
    process.stdout.write(
      `${JSON.stringify(
        {
          scanned: report.scanned,
          unread: report.unread,
          candidates: report.candidates,
          lanes: report.lanes,
        },
        null,
        2,
      )}\n`,
    );
    return EXIT.ok;
  }
  process.stdout.write(renderSweep(report, painter(options.color)));
  return EXIT.ok;
}

export function runAssurance(options: CliOptions): number {
  const paint = painter(options.color);
  const context = loadContext(options);
  const config = resolvedFor(options, context);
  const report = evaluateAssurance(
    context.root,
    config.assurance,
    configuredAdapterIds(config.adapters),
  );
  const width = Math.max(10, ...ASSURANCE_LANES.map((lane) => lane.length));
  process.stdout.write(`${paint.bold('assurance')}  ${ASSURANCE_LANES.length} lanes\n\n`);
  for (const lane of ASSURANCE_LANES) {
    const entry = config.assurance[lane];
    if (entry === undefined) {
      process.stdout.write(`  ${paint.red('missing ')}  ${lane.padEnd(width)}  not classified\n`);
      continue;
    }
    if (entry.kind === 'waived' || entry.kind === 'debt') {
      const label = entry.kind === 'debt' ? paint.red('debt    ') : paint.yellow('waived  ');
      process.stdout.write(`  ${label}  ${lane.padEnd(width)}  ${entry.reason}\n`);
      continue;
    }
    const adapter = entry.adapter === undefined ? '' : ` via ${entry.adapter}`;
    if (report.satisfied.includes(lane)) {
      process.stdout.write(
        `  ${paint.green('evidence')}  ${lane.padEnd(width)}  ${entry.evidence.join(', ')}${adapter}\n`,
      );
      continue;
    }
    process.stdout.write(
      `  ${paint.red('stale   ')}  ${lane.padEnd(width)}  ${entry.evidence.join(', ')}${adapter} · declared, and not on disk\n`,
    );
  }
  process.stdout.write(
    `\n${report.satisfied.length} with evidence, ${report.stale.length} stale, ${report.waived.length} waived, ${report.debt.length} as debt, ${report.missing.length} missing\n`,
  );
  if (report.waived.length > 0) process.stdout.write(`\n${paint.dim(report.drift)}\n`);
  if (report.violations.length === 0) {
    process.stdout.write('every risk lane is answered\n');
    return EXIT.ok;
  }
  for (const violation of report.violations) {
    process.stderr.write(`error: ${violation.message}\n`);
  }
  process.stderr.write(
    'hint: a lane is satisfied by evidence or waived with a reason. Both are answers; silence is not.\n',
  );
  return EXIT.gateFailed;
}

export function runPipeline(options: CliOptions): number {
  const context = loadContext(options);
  const config = resolvedFor(options, context);
  const report = evaluatePipeline(context.root, config.pipeline, { runChecks: true });
  if (options.format === 'json') {
    process.stdout.write(
      `${JSON.stringify(
        {
          required: config.pipeline.required,
          capabilities: report.rows.map((row) => ({ id: row.id, status: row.status, detail: row.detail })),
          violations: report.violations.map((violation) => violation.message),
        },
        null,
        2,
      )}
`,
    );
    return report.violations.length > 0 ? EXIT.gateFailed : EXIT.ok;
  }
  const paint = painter(options.color);
  const width = Math.max(10, ...PIPELINE_CAPABILITIES.map((id) => id.length));
  const required = new Set(config.pipeline.required);
  process.stdout.write(
    `${paint.bold('pipeline')}  ${PIPELINE_CAPABILITIES.length} capabilities · ${required.size} required

`,
  );
  for (const row of report.rows) {
    const mark = required.has(row.id) ? '*' : ' ';
    const label =
      row.status === 'proven'
        ? paint.green('proven     ')
        : row.status === 'scaffolded'
          ? paint.yellow('scaffolded ')
          : row.status === 'waived'
            ? paint.yellow('waived     ')
            : row.status === 'debt'
              ? paint.red('debt       ')
              : row.status === 'broken'
                ? paint.red('broken     ')
                : paint.dim('missing    ');
    process.stdout.write(` ${mark} ${row.id.padEnd(width)}  ${label}  ${row.detail}
`);
  }
  const proven = report.rows.filter((row) => row.status === 'proven').length;
  process.stdout.write(`
${proven} proven · ${report.violations.length} problem(s) among the required ones
`);
  if (report.violations.length === 0) return EXIT.ok;
  for (const violation of report.violations) process.stderr.write(`error: ${violation.message}
`);
  return EXIT.gateFailed;
}

export function runMergeGate(options: CliOptions): number {
  const number = options.targets[0];
  const context = loadContext({ ...options, targets: [] });
  const config = resolvedFor(options, context);
  const query = [
    'pr',
    'view',
    ...(number === undefined ? [] : [number]),
    '--json',
    'number,title,state,url,mergeable,statusCheckRollup',
  ];
  const result = runExec({ command: 'gh', args: query, timeoutMs: 60_000 }, context.root);
  if (result.missing) {
    throw new UsageError(
      'the merge gate needs the gh CLI, and gh is not installed',
      'install gh and authenticate, or read the pull request yourself and do not claim the gate passed',
    );
  }
  if (result.status !== 0) {
    throw new UsageError(
      `gh could not read the pull request: ${result.stderr.trim() === '' ? `exit ${String(result.status)}` : result.stderr.trim()}`,
      'run `gh auth status` and confirm this branch has a pull request',
    );
  }
  let pr: PullRequestView;
  try {
    pr = JSON.parse(result.stdout) as PullRequestView;
  } catch {
    throw new UsageError('gh returned output that is not JSON', 'this is a gh version problem, not a gate problem');
  }
  const evaluation = evaluatePullRequest(pr, config.requiredChecks);
  process.stdout.write(`PR #${String(pr.number ?? '?')}: ${pr.title ?? ''}\n`);
  if (pr.url !== undefined) process.stdout.write(`${pr.url}\n`);
  for (const line of evaluation.lines) process.stdout.write(`  ${line}\n`);
  if (config.requiredChecks.length === 0) {
    process.stdout.write(
      '\nno requiredChecks are configured, so every reported check had to be green. List the names you ' +
        'actually require in slopbuster.config.json: a check that is renamed then fails this gate instead of vanishing.\n',
    );
  }
  if (evaluation.unreported.length > 0) {
    process.stdout.write(`\nrequired but not reported: ${evaluation.unreported.join(', ')}\n`);
  }
  if (!evaluation.ok) {
    process.stderr.write('do not merge: a required check is not green\n');
    return EXIT.gateFailed;
  }
  process.stdout.write('every required check is green\n');
  return EXIT.ok;
}

export function runUpstream(options: CliOptions): number {
  const paint = painter(options.color);
  const context = loadContext(options);
  const manifest = readUpstreamManifest(context.root);
  const { checked, drift, upstreams } = verifyUpstreams(context.root, manifest);
  const width = Math.max(12, ...upstreams.map((upstream) => upstream.id.length));
  process.stdout.write(
    `${paint.bold('upstreams')}  ${upstreams.length} pinned, ${checked} check(s), ${drift.length} drift\n\n`,
  );
  for (const upstream of upstreams) {
    const drifted = drift.some((entry) => entry.upstream === upstream.id);
    const mark = drifted ? paint.red('drift') : paint.green('ok   ');
    process.stdout.write(
      `  ${mark}  ${upstream.id.padEnd(width)}  ${upstream.license.padEnd(11)}  ${upstream.commit.slice(0, 8)}  ${upstream.consumed}\n`,
    );
    process.stdout.write(`         ${upstream.files.length} file(s), ${upstream.version}, ${upstream.repo}\n`);
  }
  if (drift.length === 0) {
    process.stdout.write('\nevery vendored file matches the commit it was copied from\n');
    return EXIT.ok;
  }
  process.stdout.write('');
  for (const entry of drift) {
    process.stderr.write(`error: ${entry.upstream} ${entry.path}: ${entry.kind}: ${entry.message}\n`);
  }
  process.stderr.write(
    'hint: re-vendor the file and update vendor/upstreams.json in the same commit, or remove the wiring entry\n',
  );
  return EXIT.gateFailed;
}

export async function runBrief(options: CliOptions): Promise<number> {
  const context = loadContext(options);
  const config = resolvedFor(options, context);
  const baseline = readBaseline(context.baselinePath);
  const result = await run(options, context, config, baseline);
  const partition = partitionFindings(result.findings, baseline);
  const blocking = partition.fresh.filter((finding) => finding.severity !== 'info');
  const lines: string[] = [BRIEF_TEMPLATE_HEADER];
  lines.push(
    `Verdict: ${result.verdict.toUpperCase()} · score ${result.score.toFixed(1)} / 100 · floor ${result.minScore}`,
  );
  lines.push('');
  if (blocking.length === 0) {
    lines.push('No blocking finding. The gate passes; nothing here needs fixing.');
    lines.push('');
  } else {
    for (const [ruleId, findings] of groupByRule(blocking)) {
      const rule = rulesById.get(ruleId);
      lines.push(`### ${ruleId} ${rule?.title ?? ''} (${findings.length})`);
      if (rule !== undefined) lines.push(`_${rule.summary}_ Fix: ${rule.fix}`);
      lines.push('');
      for (const finding of findings) {
        const place =
          finding.file === undefined
            ? ''
            : `\`${finding.file}${finding.line === undefined ? '' : `:${finding.line}`}\``;
        lines.push(`- ${place} ${finding.message}`);
      }
      lines.push('');
    }
  }
  if (result.unverified.length > 0) {
    lines.push('### Not checked');
    lines.push('');
    for (const entry of result.unverified) lines.push(`- ${entry}`);
    lines.push('');
  }
  lines.push(BRIEF_TEMPLATE_FOOTER);
  const target = join(context.root, '.slopbuster', 'brief.md');
  mkdirSync(join(context.root, '.slopbuster'), { recursive: true });
  writeFileSync(target, lines.join('\n'), 'utf8');
  process.stdout.write(`wrote ${target}\n`);
  process.stdout.write(`${blocking.length} blocking finding(s) for an agent to fix\n`);
  return result.verdict === 'fail' ? EXIT.gateFailed : EXIT.ok;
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
