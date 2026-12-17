import process from 'node:process';
import { EXIT } from '../core/errors.ts';
import { runEngine } from '../core/engine.ts';
import { commandExists, resetBinCache, runExec } from '../core/exec.ts';
import {
  TOOLCHAIN,
  detectEcosystems,
  executeSetup,
  planIsEmpty,
  planNeedsInstaller,
  planSetup,
  plannedCommands,
} from '../core/toolchain.ts';
import { adapterReadiness } from '../gates/adapter.ts';
import { painter } from '../report/style.ts';
import { loadContext, resolvedFor } from './commands.ts';
import type { LoadedContext } from './commands.ts';
import type { Ecosystem, SetupOutcome, SetupPlan, SetupTool } from '../core/toolchain.ts';
import type { AdapterReadiness } from '../gates/adapter.ts';
import type { Painter } from '../report/style.ts';
import type { CliOptions, ResolvedConfig, SourceFile } from '../core/types.ts';

interface ProjectProbe {
  readonly files: readonly SourceFile[];
  readonly readiness: Map<string, AdapterReadiness>;
  readonly detected: readonly Ecosystem[];
}

async function probeProject(context: LoadedContext, config: ResolvedConfig): Promise<ProjectProbe> {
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
  return {
    files: probe.files,
    readiness: adapterReadiness(context.root, probe.files, config),
    detected: detectEcosystems(probe.files.map((file) => file.path)),
  };
}

function readinessTest(context: LoadedContext, probe: ProjectProbe): (adapterId: string) => boolean {
  return (adapterId: string): boolean => {
    if (probe.readiness.get(adapterId)?.state !== 'ready') return false;
    const recipe = TOOLCHAIN.find((entry) => entry.adapterId === adapterId);
    if (recipe === undefined || recipe.probe.length === 0) return true;
    const [binary, ...args] = recipe.probe;
    if (binary === undefined) return true;
    return runExec({ command: binary, args, timeoutMs: 60_000 }, context.root).ok;
  };
}

function planFor(
  context: LoadedContext,
  config: ResolvedConfig,
  probe: ProjectProbe,
  options: CliOptions,
): SetupPlan {
  return planSetup({
    declared: config.adapters.map((adapter) => ({
      id: adapter.id,
      title: adapter.title,
      command: adapter.command ?? '',
      detected: probe.readiness.get(adapter.id)?.state !== 'skipped',
      binaryDriven: adapter.detect.length === 0 || adapter.detect.some((marker) => marker.startsWith('bin:')),
      reason: probe.readiness.get(adapter.id)?.reason ?? 'no marker matched',
    })),
    ready: readinessTest(context, probe),
    available: (binary: string) => binary !== '' && commandExists(context.root, binary),
    detected: probe.detected,
    only: options.ecosystems,
  });
}

function stateLabel(tool: SetupTool, paint: Painter): string {
  if (tool.state === 'ready') return paint.green('ready       ');
  if (tool.state === 'installable') return paint.green('installable ');
  if (tool.state === 'instructions') return paint.dim('instructions');
  if (tool.state === 'not-detected') return paint.dim('n/a         ');
  return paint.yellow('blocked     ');
}

function printPlan(plan: SetupPlan, detected: readonly Ecosystem[], paint: Painter): void {
  const tools = plan.groups.flatMap((group) => group.tools);
  const detectedLine = detected.length === 0 ? 'none detected' : detected.join(', ');
  process.stdout.write(`${paint.bold('setup')}  ${tools.length} declared tool(s)  ·  detected here: ${detectedLine}\n\n`);
  const width = Math.max(12, ...tools.map((tool) => tool.label.length));
  for (const group of plan.groups) {
    const suffix = group.detected ? paint.dim(' (detected)') : '';
    process.stdout.write(`${paint.bold(group.ecosystem)}${suffix}\n`);
    for (const tool of group.tools) {
      const detail = tool.state === 'installable' ? tool.argv.join(' ') : tool.note;
      process.stdout.write(`  ${stateLabel(tool, paint)} ${tool.label.padEnd(width)}  ${detail}\n`);
    }
    process.stdout.write('\n');
  }
}

function printAskTail(detected: readonly Ecosystem[]): void {
  const suggestion = detected.length === 0 ? 'node' : detected.join(',');
  process.stdout.write(
    'nothing was installed. Ask which ecosystems this project should set up, then run:\n' +
      `  slopbuster setup --ecosystems ${suggestion} --yes\n`,
  );
}

export type InstallerExec = (
  argv: readonly string[],
  root: string,
) => { readonly ok: boolean; readonly output: string };

export interface SetupDeps {
  readonly exec: InstallerExec;
}

const realExec: InstallerExec = (argv, root) => {
  const [binary, ...args] = argv;
  if (binary === undefined) return { ok: false, output: 'the plan holds an empty command' };
  const result = runExec({ command: binary, args, timeoutMs: 1_800_000 }, root);
  const output =
    result.missing === true ? `command not found: ${binary}` : result.stderr.trim() || result.stdout.trim();
  return { ok: result.ok, output };
};

function runInstallers(
  plan: SetupPlan,
  context: LoadedContext,
  paint: Painter,
  exec: InstallerExec,
): readonly SetupOutcome[] {
  const outcomes = executeSetup(plan, (argv) => exec(argv, context.root));
  resetBinCache();
  for (const outcome of outcomes) {
    const mark = outcome.ok ? paint.green('ran   ') : paint.red('failed');
    const first = outcome.output.split('\n')[0] ?? '';
    process.stdout.write(`  ${mark} ${outcome.argv.join(' ')}${outcome.ok ? '' : `  ·  ${first}`}\n`);
  }
  return outcomes;
}

function printProof(
  context: LoadedContext,
  config: ResolvedConfig,
  probe: ProjectProbe,
  plan: SetupPlan,
  outcomes: readonly SetupOutcome[],
  paint: Painter,
): readonly string[] {
  const after = adapterReadiness(context.root, probe.files, config);
  const installed = [...new Set(outcomes.map((outcome) => outcome.adapterId))];
  const blocked = planNeedsInstaller(plan);
  const problems: string[] = [];
  process.stdout.write('\n');
  for (const id of installed) {
    const adapter = config.adapters.find((entry) => entry.id === id);
    const command = adapter?.command ?? '';
    const onPath = command !== '' && commandExists(context.root, command);
    const ready = after.get(id)?.state === 'ready';
    if (!onPath) {
      problems.push(id);
      process.stdout.write(`  ${paint.yellow('missing')} ${id}\n`);
      continue;
    }
    if (ready) {
      process.stdout.write(`  ${paint.green('ready  ')} ${id}\n`);
      continue;
    }
    process.stdout.write(`  ${paint.yellow('installed')} ${id}  ·  the tool is on PATH, the adapter still needs its config\n`);
  }
  const width = Math.max(12, ...blocked.map((tool) => tool.adapterId.length));
  for (const tool of blocked) {
    process.stdout.write(`  ${paint.yellow('blocked')} ${tool.adapterId.padEnd(width)}  ${tool.note}\n`);
  }
  const failed = outcomes.filter((outcome) => !outcome.ok).map((outcome) => outcome.adapterId);
  const stillBlocked = blocked.map((tool) => tool.adapterId);
  return [...new Set([...failed, ...problems, ...stillBlocked])];
}

export async function runSetup(options: CliOptions, deps: SetupDeps = { exec: realExec }): Promise<number> {
  const context = loadContext(options);
  const config = resolvedFor(options, context);
  const paint = painter(options.color);
  const probe = await probeProject(context, config);
  const plan = planFor(context, config, probe, options);
  printPlan(plan, probe.detected, paint);

  if (options.ecosystems === null) {
    printAskTail(probe.detected);
    return EXIT.ok;
  }
  if (planIsEmpty(plan)) {
    process.stdout.write(`${paint.green('nothing to install')}: every declared tool is ready or needs no installer\n`);
    return EXIT.ok;
  }
  if (!options.yes) {
    const planned = plannedCommands(plan).length;
    process.stdout.write(`${paint.dim('dry run.')} ${planned} command(s) planned; add --yes to run them\n`);
    return EXIT.ok;
  }

  const outcomes = runInstallers(plan, context, paint, deps.exec);
  const problems = printProof(context, config, probe, plan, outcomes, paint);
  if (problems.length > 0) {
    process.stderr.write(`error: ${problems.join(', ')} could not be installed\n`);
    process.stderr.write('hint: install the missing installer named above, or narrow --ecosystems, then run setup again\n');
    return EXIT.tool;
  }
  process.stdout.write(`\nnext: ${paint.bold('slopbuster doctor')} to confirm, then ${paint.bold('slopbuster check')}\n`);
  return EXIT.ok;
}
