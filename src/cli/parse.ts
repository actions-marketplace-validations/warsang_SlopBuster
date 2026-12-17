import process from 'node:process';
import { UsageError } from '../core/errors.ts';
import { ECOSYSTEMS } from '../core/toolchain.ts';
import type { Ecosystem } from '../core/toolchain.ts';

const KNOWN_ECOSYSTEMS: ReadonlySet<string> = new Set<string>(ECOSYSTEMS);
import type { CliOptions } from '../core/types.ts';

export const HELP = `slopbuster: score a codebase for slop and fail the build when the score regresses

Usage
  slopbuster <command> [options]

Commands
  check                 run every gate, print the report, set the exit code (default)
  score                 print just the score, machine readable
  init                  scaffold config, CI workflow and the agent snippet
  setup                 install the toolchain the config declares, for the ecosystems you name
  baseline              record the current state as the accepted baseline
  baseline --prune      remove ledger entries that no longer match the tree
  rules                 list the built-in rules
  explain <RULE>        explain one rule: why it exists and how to fix it
  doctor                show which adapters were detected and which are missing
  upstream              verify every vendored upstream still matches its pinned commit
  merge-gate [pr]       fail unless every required CI check is green on the pull request
  assurance             answer every deep-risk lane with evidence or a written waiver
  pipeline              report every pipeline capability and prove the required ones
  sweep                 ontology candidates and lane signals, as questions, never a gate
  brief                 write .slopbuster/brief.md, the fix brief an agent should read
  help                  this text
  version               print the version

Options
  --config <path>       config file (default: slopbuster.config.json, searched upwards)
  --baseline <path>     baseline file (default: slopbuster.baseline.json)
  --format <fmt>        text | json | sarif | markdown            (default: text)
  --gates <ids>         comma separated gate ids to run
  --rules <ids>         comma separated rule ids to run
  --min-score <n>       override the score floor
  --scope <path>        run inside one directory
  --no-adapters         run only the built-in rules
  --no-native           run only the adapters
  --strict              warnings fail the run
  --tier <fast|deep>    deep runs the checks that take minutes (default: fast)
  --require <ids>       doctor exits non-zero unless each named adapter is ready
  --ecosystems <ids>    setup: node,python,go,rust,shell  (without it, setup only prints the plan)
  --yes                 setup: run the planned installers instead of printing them
  --quiet               suppress progress output
  --verbose             list every finding, not the first forty
  --no-color            disable ANSI colour
  --write               also write the report to slopbuster.md
  -h, --help            this text
  -v, --version         print the version

Exit codes
  0  pass        1  a gate failed        2  bad usage        3  SlopBuster could not run

Enforcement lives in slopbuster.baseline.json. Run \`slopbuster baseline --prune\` after fixing
findings. Never raise a count to make the gate green.
`;

export interface ParseResult {
  readonly options: CliOptions;
  readonly error?: string | undefined;
}

const FORMATS: readonly CliOptions['format'][] = ['text', 'json', 'sarif', 'markdown'];

export function emptyOptions(): CliOptions {
  return {
    command: 'check',
    targets: [],
    format: 'text',
    quiet: false,
    verbose: false,
    color: false,
    configPath: null,
    baselinePath: null,
    gates: null,
    rules: null,
    minScore: null,
    noAdapters: false,
    noNative: false,
    strict: false,
    tier: 'fast',
    requireReady: null,
    write: false,
    help: false,
    version: false,
    baselineMode: 'update',
    ecosystems: null,
    yes: false,
  };
}

function splitList(value: string): readonly string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function expandEquals(argv: readonly string[]): readonly string[] {
  const expanded: string[] = [];
  for (const raw of argv) {
    if (raw.startsWith('--') && raw.includes('=')) {
      const split = raw.indexOf('=');
      expanded.push(raw.slice(0, split), raw.slice(split + 1));
      continue;
    }
    expanded.push(raw);
  }
  return expanded;
}

interface Draft {
  command: string;
  commandSeen: boolean;
  targets: string[];
  format: CliOptions['format'];
  quiet: boolean;
  verbose: boolean;
  color: boolean;
  configPath: string | null;
  baselinePath: string | null;
  gates: readonly string[] | null;
  rules: readonly string[] | null;
  minScore: number | null;
  noAdapters: boolean;
  noNative: boolean;
  strict: boolean;
  tier: CliOptions['tier'];
  requireReady: readonly string[] | null;
  write: boolean;
  help: boolean;
  version: boolean;
  baselineMode: CliOptions['baselineMode'];
  ecosystems: readonly Ecosystem[] | null;
  yes: boolean;
}

const FLAGS = new Set([
  '--quiet',
  '--verbose',
  '--no-color',
  '--no-adapters',
  '--no-native',
  '--strict',
  '--write',
  '--prune',
  '--init',
  '--yes',
]);

const VALUED = new Set([
  '--config',
  '--baseline',
  '--format',
  '--gates',
  '--rules',
  '--min-score',
  '--scope',
  '--tier',
  '--require',
  '--ecosystems',
]);

function applyFlag(draft: Draft, arg: string): boolean {
  if (arg === '-h' || arg === '--help') {
    draft.help = true;
    return true;
  }
  if (arg === '-v' || arg === '--version') {
    draft.version = true;
    return true;
  }
  if (arg === '--quiet') draft.quiet = true;
  else if (arg === '--verbose') draft.verbose = true;
  else if (arg === '--no-color') draft.color = false;
  else if (arg === '--no-adapters') draft.noAdapters = true;
  else if (arg === '--no-native') draft.noNative = true;
  else if (arg === '--strict') draft.strict = true;
  else if (arg === '--write') draft.write = true;
  else if (arg === '--prune') draft.baselineMode = 'prune';
  else if (arg === '--init') draft.baselineMode = 'init';
  else if (arg === '--yes') draft.yes = true;
  else return false;
  return true;
}

function applyValue(draft: Draft, arg: string, value: string): string | null {
  if (arg === '--require') {
    draft.requireReady = splitList(value);
    return null;
  }
  if (arg === '--tier') {
    if (value !== 'fast' && value !== 'deep') return `--tier takes fast or deep, got ${value}`;
    draft.tier = value;
    return null;
  }
  if (arg === '--ecosystems') {
    const requested = splitList(value);
    const unknown = requested.find((item) => !KNOWN_ECOSYSTEMS.has(item));
    if (unknown !== undefined) return `--ecosystems takes ${ECOSYSTEMS.join(', ')}, got ${unknown}`;
    draft.ecosystems = requested.filter((item): item is Ecosystem => KNOWN_ECOSYSTEMS.has(item));
    return null;
  }
  if (arg === '--config') {
    draft.configPath = value;
    return null;
  }
  if (arg === '--baseline') {
    draft.baselinePath = value;
    return null;
  }
  if (arg === '--format') {
    const format = FORMATS.find((candidate) => candidate === value);
    if (format === undefined) return `--format must be one of ${FORMATS.join(', ')}`;
    draft.format = format;
    return null;
  }
  if (arg === '--gates') {
    draft.gates = splitList(value);
    return null;
  }
  if (arg === '--rules') {
    draft.rules = splitList(value);
    return null;
  }
  if (arg === '--min-score') {
    const score = Number(value);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      return '--min-score must be a number between 0 and 100';
    }
    draft.minScore = score;
    return null;
  }
  draft.targets.push(value);
  return null;
}

function draftFrom(base: CliOptions): Draft {
  return {
    command: base.command,
    commandSeen: false,
    targets: [],
    format: base.format,
    quiet: base.quiet,
    verbose: base.verbose,
    color: base.color,
    configPath: base.configPath,
    baselinePath: base.baselinePath,
    gates: base.gates,
    rules: base.rules,
    minScore: base.minScore,
    noAdapters: base.noAdapters,
    noNative: base.noNative,
    strict: base.strict,
    tier: base.tier,
    requireReady: base.requireReady,
    write: base.write,
    help: base.help,
    version: base.version,
    baselineMode: base.baselineMode,
    ecosystems: base.ecosystems,
    yes: base.yes,
  };
}

function optionsFrom(draft: Draft): CliOptions {
  return {
    command: draft.command,
    targets: draft.targets,
    format: draft.format,
    quiet: draft.quiet,
    verbose: draft.verbose,
    color: draft.color,
    configPath: draft.configPath,
    baselinePath: draft.baselinePath,
    gates: draft.gates,
    rules: draft.rules,
    minScore: draft.minScore,
    requireReady: draft.requireReady,
    noAdapters: draft.noAdapters,
    noNative: draft.noNative,
    strict: draft.strict,
    tier: draft.tier,
    write: draft.write,
    help: draft.help,
    version: draft.version,
    baselineMode: draft.baselineMode,
    ecosystems: draft.ecosystems,
    yes: draft.yes,
  };
}

export function parseArgs(argv: readonly string[]): ParseResult {
  const draft = draftFrom(emptyOptions());
  draft.color = process.stdout.isTTY === true;
  const expanded = expandEquals(argv);
  for (let index = 0; index < expanded.length; index += 1) {
    const arg = expanded[index] as string;
    if (FLAGS.has(arg) || arg === '-h' || arg === '--help' || arg === '-v' || arg === '--version') {
      applyFlag(draft, arg);
      continue;
    }
    if (VALUED.has(arg)) {
      const value = expanded[index + 1];
      if (value === undefined) throw new UsageError(`${arg} needs a value`);
      index += 1;
      const problem = applyValue(draft, arg, value);
      if (problem !== null) return { options: emptyOptions(), error: problem };
      continue;
    }
    if (arg.startsWith('-')) return { options: emptyOptions(), error: `unknown option ${arg}` };
    if (!draft.commandSeen) {
      draft.command = arg;
      draft.commandSeen = true;
      continue;
    }
    draft.targets.push(arg);
  }
  if (draft.yes && draft.ecosystems === null) {
    return { options: emptyOptions(), error: '--yes needs --ecosystems: name the ecosystems you want installed' };
  }
  return { options: optionsFrom(draft) };
}
