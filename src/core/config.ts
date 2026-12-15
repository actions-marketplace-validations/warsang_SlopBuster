import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import process from 'node:process';
import { ConfigError } from './errors.ts';
import { parseAssuranceLanes } from './assurance.ts';
import { emptyPipeline, parsePipeline } from './pipeline.ts';
import type {
  AdapterSpec,
  Dialect,
  GateConfig,
  InvariantConfig,
  RuleUserConfig,
  ResolvedConfig,
  ScopeConfig,
  Severity,
  UserConfig,
} from './types.ts';
import { DEFAULT_IGNORE } from './walk.ts';
import { CONFIGURABLE_DIALECTS, sourcesWithDialects } from './dialects.ts';
import { presetAdapters } from './adapters.ts';
import { CONFIG_FILENAME } from './literals.ts';

export { CONFIG_FILENAME };

export const BASELINE_FILENAME = 'slopbuster.baseline.json';

export const DEFAULT_SOURCES: readonly string[] = [
  '**/*.ts',
  '**/*.tsx',
  '**/*.mts',
  '**/*.cts',
  '**/*.js',
  '**/*.mjs',
  '**/*.cjs',
  '**/*.jsx',
  '**/*.py',
  '**/*.go',
  '**/*.rs',
  '**/*.sh',
];

export const DEFAULT_TESTS: readonly string[] = [
  '**/*.test.ts',
  '**/*.test.tsx',
  '**/*.test.js',
  '**/*.test.mjs',
  '**/*.spec.ts',
  '**/*.spec.js',
  '**/test_*.py',
  '**/*_test.py',
  '**/*_test.go',
  '**/*_test.rs',
  '**/test/**/*.ts',
  '**/test/**/*.js',
  '**/test/**/*.py',
  '**/tests/**/*.ts',
  '**/tests/**/*.js',
  '**/tests/**/*.py',
];

export const DEFAULT_DOCS: readonly string[] = ['**/*.md', '**/*.mdx'];

const TOP_LEVEL_KEYS: readonly string[] = [
  'version',
  'minScore',
  'tolerance',
  'sources',
  'tests',
  'docs',
  'ignore',
  'dialects',
  'scopes',
  'rules',
  'gates',
  'adapters',
  'invariants',
  'customGates',
  'requiredChecks',
  'assurance',
  'pipeline',
  'maxDuplicateBlockLines',
  'minimumDuplicateBlockLines',
  'report',
  '$schema',
];

const SEVERITIES: ReadonlySet<string> = new Set(['error', 'warning', 'info']);

function readJsonFile(path: string): Record<string, unknown> {
  if (!existsSync(path)) {
    throw new ConfigError(`cannot read ${path}: file does not exist`, 'run `slopbuster init` to create one');
  }
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new ConfigError(`cannot read ${path}: ${(error as Error).message}`);
  }
  try {
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ConfigError(`${path} must contain a JSON object`);
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError(`${path} is not valid JSON: ${(error as Error).message}`);
  }
}

function suggest(key: string, allowed: readonly string[]): string {
  let best = '';
  let bestScore = Number.POSITIVE_INFINITY;
  for (const candidate of allowed) {
    const distance = editDistance(key.toLowerCase(), candidate.toLowerCase());
    if (distance < bestScore) {
      bestScore = distance;
      best = candidate;
    }
  }
  return bestScore <= 3 ? ` (did you mean "${best}"?)` : '';
}

function editDistance(left: string, right: string): number {
  const rows = left.length + 1;
  const columns = right.length + 1;
  const grid: number[] = new Array<number>(rows * columns).fill(0);
  for (let row = 0; row < rows; row += 1) grid[row * columns] = row;
  for (let column = 0; column < columns; column += 1) grid[column] = column;
  for (let row = 1; row < rows; row += 1) {
    for (let column = 1; column < columns; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      const deletion = (grid[(row - 1) * columns + column] as number) + 1;
      const insertion = (grid[row * columns + column - 1] as number) + 1;
      const substitution = (grid[(row - 1) * columns + column - 1] as number) + cost;
      grid[row * columns + column] = Math.min(deletion, insertion, substitution);
    }
  }
  return grid[rows * columns - 1] as number;
}

function assertKnownKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  where: string,
): void {
  for (const key of Object.keys(value)) {
    if (allowed.includes(key)) continue;
    throw new ConfigError(`unknown key "${key}" in ${where}${suggest(key, allowed)}`, `allowed keys: ${allowed.join(', ')}`);
  }
}

function stringList(value: unknown, field: string, fallback: readonly string[]): readonly string[] {
  if (value === undefined) return fallback;
  if (!Array.isArray(value)) throw new ConfigError(`${field} must be an array of strings`);
  return value.map((item, index) => {
    if (typeof item !== 'string' || item.trim() === '') {
      throw new ConfigError(`${field}[${index}] must be a non-empty string`);
    }
    return item;
  });
}

function finiteNumber(value: unknown, field: string, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ConfigError(`${field} must be a finite number`);
  }
  if (value < min || value > max) {
    throw new ConfigError(`${field} must be between ${min} and ${max}, got ${value}`);
  }
  return value;
}

function parseScopes(value: unknown): readonly ScopeConfig[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ConfigError('scopes must be an array');
  return value.map((item, index) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new ConfigError(`scopes[${index}] must be an object`);
    }
    const entry = item as Record<string, unknown>;
    assertKnownKeys(entry, ['path', 'minScore', 'weight'], `scopes[${index}]`);
    if (typeof entry.path !== 'string' || entry.path.trim() === '') {
      throw new ConfigError(`scopes[${index}].path must be a non-empty string`);
    }
    return {
      path: entry.path.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, ''),
      minScore:
        entry.minScore === undefined
          ? undefined
          : finiteNumber(entry.minScore, `scopes[${index}].minScore`, 90, 0, 100),
      weight:
        entry.weight === undefined
          ? undefined
          : finiteNumber(entry.weight, `scopes[${index}].weight`, 1, 0, 1000),
    };
  });
}

function parseRules(value: unknown): Readonly<Record<string, RuleUserConfig>> {
  if (value === undefined) return {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigError('rules must be an object keyed by rule id');
  }
  const output: Record<string, RuleUserConfig> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ConfigError(`rules.${key} must be an object`);
    }
    const entry = raw as Record<string, unknown>;
    assertKnownKeys(entry, ['enabled', 'severity', 'weight', 'budget', 'options'], `rules.${key}`);
    if (entry.severity !== undefined) {
      if (typeof entry.severity !== 'string' || !SEVERITIES.has(entry.severity)) {
        throw new ConfigError(`rules.${key}.severity must be one of error, warning, info`);
      }
    }
    output[key] = {
      enabled: entry.enabled === undefined ? undefined : assertBoolean(entry.enabled, `rules.${key}.enabled`),
      severity: entry.severity as Severity | undefined,
      weight: entry.weight === undefined ? undefined : finiteNumber(entry.weight, `rules.${key}.weight`, 1, 0, 100),
      budget: entry.budget === undefined ? undefined : finiteNumber(entry.budget, `rules.${key}.budget`, 10, 0, 100_000),
      options:
        entry.options === undefined
          ? undefined
          : assertObject(entry.options, `rules.${key}.options`),
    };
  }
  return output;
}

function assertBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new ConfigError(`${field} must be true or false`);
  return value;
}

function assertObject(value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigError(`${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

function parseGates(value: unknown): Readonly<Record<string, GateConfig>> {
  if (value === undefined) return {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigError('gates must be an object keyed by gate id');
  }
  const output: Record<string, GateConfig> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const entry = assertObject(raw, `gates.${key}`);
    assertKnownKeys(
      entry,
      ['enabled', 'weight', 'blocking', 'command', 'args', 'timeoutMs', 'root', 'note'],
      `gates.${key}`,
    );
    const enabled = entry.enabled;
    if (enabled !== undefined && typeof enabled !== 'boolean' && enabled !== 'auto') {
      throw new ConfigError(`gates.${key}.enabled must be true, false or "auto"`);
    }
    output[key] = {
      enabled: enabled as boolean | 'auto' | undefined,
      weight: entry.weight === undefined ? undefined : finiteNumber(entry.weight, `gates.${key}.weight`, 1, 0, 100),
      blocking: entry.blocking === undefined ? undefined : assertBoolean(entry.blocking, `gates.${key}.blocking`),
      command: entry.command === undefined ? undefined : assertString(entry.command, `gates.${key}.command`),
      args: entry.args === undefined ? undefined : stringList(entry.args, `gates.${key}.args`, []),
      timeoutMs:
        entry.timeoutMs === undefined
          ? undefined
          : finiteNumber(entry.timeoutMs, `gates.${key}.timeoutMs`, 600_000, 1_000, 3_600_000),
      root: entry.root === undefined ? undefined : assertString(entry.root, `gates.${key}.root`),
      note: entry.note === undefined ? undefined : assertString(entry.note, `gates.${key}.note`),
    };
  }
  return output;
}

function assertString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ConfigError(`${field} must be a non-empty string`);
  }
  return value;
}

const PARSE_MODES: ReadonlySet<string> = new Set([
  'exit',
  'stream',
  'eslint-json',
  'sarif',
  'desloppify',
  'specular-findings',
]);

const ADAPTER_KEYS = [
  'id',
  'title',
  'minScore',
  'tier',
  'minimumScore',
  'detect',
  'source',
  'artifact',
  'command',
  'args',
  'parse',
  'weight',
  'blocking',
  'enabled',
  'timeoutMs',
  'note',
  'pattern',
  'root',
];

function parseAdapters(value: unknown): readonly AdapterSpec[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new ConfigError('adapters must be an array');
  return value.map((item, index) => {
    const entry = assertObject(item, `adapters[${index}]`);
    assertKnownKeys(entry, ADAPTER_KEYS, `adapters[${index}]`);
    if (typeof entry.parse !== 'string' || !PARSE_MODES.has(entry.parse)) {
      throw new ConfigError(
        `adapters[${index}].parse must be one of ${[...PARSE_MODES].join(', ')}`,
      );
    }
    const source = entry.source;
    if (source !== undefined && source !== 'command' && source !== 'artifact') {
      throw new ConfigError(`adapters[${index}].source must be command or artifact`);
    }
    const artifact =
      entry.artifact === undefined ? undefined : assertString(entry.artifact, `adapters[${index}].artifact`);
    const useArtifact = source === 'artifact' || artifact !== undefined;
    if (useArtifact && artifact === undefined) {
      throw new ConfigError(
        `adapters[${index}] sets source: artifact but no artifact path`,
        'an artifact adapter reads a file, so name the file it reads',
      );
    }
    if (useArtifact && entry.command !== undefined) {
      throw new ConfigError(
        `adapters[${index}] sets both artifact and command`,
        'an adapter reads a file or runs a command, not both; split it into two adapters',
      );
    }
    const tier = entry.tier;
    if (tier !== undefined && tier !== 'fast' && tier !== 'deep') {
      throw new ConfigError(`adapters[${index}].tier must be fast or deep`);
    }
    const minimumScore =
      entry.minimumScore === undefined
        ? undefined
        : finiteNumber(entry.minimumScore, `adapters[${index}].minimumScore`, 0, 0, 100);
    const minScore =
      entry.minScore === undefined
        ? undefined
        : finiteNumber(entry.minScore, `adapters[${index}].minScore`, 90, 0, 100);
    if (minimumScore !== undefined && minScore !== undefined && minScore < minimumScore) {
      throw new ConfigError(
        `adapters[${index}].minScore ${minScore} is below this adapter's minimum of ${minimumScore}`,
        'the minimum is the lowest floor the tool can be held to; a config may raise it and may not undercut it',
      );
    }
    if (!useArtifact && entry.command === undefined) {
      throw new ConfigError(
        `adapters[${index}] has no command`,
        'give it a command, or set source: artifact with an artifact path',
      );
    }
    return {
      id: assertString(entry.id, `adapters[${index}].id`),
      title: entry.title === undefined ? assertString(entry.id, `adapters[${index}].id`) : assertString(entry.title, `adapters[${index}].title`),
      detect: entry.detect === undefined ? [] : stringList(entry.detect, `adapters[${index}].detect`, []),
      source: source as AdapterSpec['source'],
      tier: tier as AdapterSpec['tier'],
      artifact,
      command: entry.command === undefined ? undefined : assertString(entry.command, `adapters[${index}].command`),
      args: entry.args === undefined ? [] : stringList(entry.args, `adapters[${index}].args`, []),
      parse: entry.parse as AdapterSpec['parse'],
      minimumScore,
      minScore,
      weight: entry.weight === undefined ? 2 : finiteNumber(entry.weight, `adapters[${index}].weight`, 2, 0, 100),
      blocking: entry.blocking === undefined ? true : assertBoolean(entry.blocking, `adapters[${index}].blocking`),
      enabled: entry.enabled === undefined ? true : assertBoolean(entry.enabled, `adapters[${index}].enabled`),
      timeoutMs:
        entry.timeoutMs === undefined
          ? 600_000
          : finiteNumber(entry.timeoutMs, `adapters[${index}].timeoutMs`, 600_000, 1_000, 3_600_000),
      note: entry.note === undefined ? undefined : assertString(entry.note, `adapters[${index}].note`),
      pattern: entry.pattern === undefined ? undefined : assertString(entry.pattern, `adapters[${index}].pattern`),
      root: entry.root === undefined ? undefined : assertString(entry.root, `adapters[${index}].root`),
    };
  });
}

function parseInvariants(value: unknown): readonly InvariantConfig[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ConfigError('invariants must be an array');
  return value.map((item, index) => {
    const entry = assertObject(item, `invariants[${index}]`);
    assertKnownKeys(entry, ['id', 'owner', 'copies', 'pattern', 'reason'], `invariants[${index}]`);
    const pattern = assertString(entry.pattern, `invariants[${index}].pattern`);
    try {
      new RegExp(pattern);
    } catch (error) {
      throw new ConfigError(`invariants[${index}].pattern is not a valid regular expression: ${(error as Error).message}`);
    }
    return {
      id: assertString(entry.id, `invariants[${index}].id`),
      owner: assertString(entry.owner, `invariants[${index}].owner`),
      copies: stringList(entry.copies, `invariants[${index}].copies`, []),
      pattern,
      reason: entry.reason === undefined ? undefined : assertString(entry.reason, `invariants[${index}].reason`),
    };
  });
}

function parseDialects(value: unknown): Readonly<Record<string, Dialect>> {
  if (value === undefined) return {};
  const entry = assertObject(value, 'dialects');
  const output: Record<string, Dialect> = {};
  for (const [extension, dialect] of Object.entries(entry)) {
    if (!/^\.[A-Za-z0-9_+-]+$/.test(extension)) {
      throw new ConfigError(
        `dialects key "${extension}" must be a file extension that starts with a dot`,
        'for example { ".java": "c-like" }',
      );
    }
    if (typeof dialect !== 'string' || !(CONFIGURABLE_DIALECTS as readonly string[]).includes(dialect)) {
      throw new ConfigError(
        `dialects["${extension}"] must be one of ${CONFIGURABLE_DIALECTS.join(', ')}`,
        'c-like reads // and /* */, hash reads #, python reads # and triple-quoted strings',
      );
    }
    output[extension.toLowerCase()] = dialect as Dialect;
  }
  return output;
}

export function findConfig(startDirectory: string): string | null {
  let directory = resolve(startDirectory);
  for (;;) {
    const candidate = join(directory, CONFIG_FILENAME);
    if (existsSync(candidate)) return candidate;
    const parent = resolve(directory, '..');
    if (parent === directory) return null;
    directory = parent;
  }
}

export function validateUserConfig(raw: unknown, source: string): UserConfig {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConfigError(`${source} must contain a JSON object`);
  }
  const value = raw as Record<string, unknown>;
  assertKnownKeys(value, TOP_LEVEL_KEYS, source);
  if (value.pipeline !== undefined) parsePipeline(value.pipeline);
  return {
    version: value.version === undefined ? 1 : finiteNumber(value.version, 'version', 1, 1, 1000),
    minScore: value.minScore === undefined ? undefined : finiteNumber(value.minScore, 'minScore', 90, 0, 100),
    tolerance: value.tolerance === undefined ? undefined : finiteNumber(value.tolerance, 'tolerance', 0.15, 0, 100),
    sources: stringList(value.sources, 'sources', DEFAULT_SOURCES),
    tests: stringList(value.tests, 'tests', DEFAULT_TESTS),
    docs: stringList(value.docs, 'docs', DEFAULT_DOCS),
    ignore: stringList(value.ignore, 'ignore', DEFAULT_IGNORE),
    dialects: parseDialects(value.dialects),
    scopes: parseScopes(value.scopes),
    rules: parseRules(value.rules),
    gates: parseGates(value.gates),
    adapters: parseAdapters(value.adapters),
    invariants: parseInvariants(value.invariants),
    customGates: stringList(value.customGates, 'customGates', []),
    requiredChecks: stringList(value.requiredChecks, 'requiredChecks', []),
    assurance: value.assurance === undefined ? undefined : parseAssuranceLanes(value.assurance),
    pipeline: value.pipeline === undefined ? undefined : (value.pipeline as Readonly<Record<string, unknown>>),
    maxDuplicateBlockLines:
      value.maxDuplicateBlockLines === undefined
        ? 40
        : finiteNumber(value.maxDuplicateBlockLines, 'maxDuplicateBlockLines', 40, 2, 5000),
    minimumDuplicateBlockLines:
      value.minimumDuplicateBlockLines === undefined
        ? 6
        : finiteNumber(value.minimumDuplicateBlockLines, 'minimumDuplicateBlockLines', 6, 2, 5000),
    report:
      value.report === undefined ? {} : assertObject(value.report, 'report'),
  };
}

export function loadUserConfig(configPath: string | null, startDirectory: string): {
  readonly config: UserConfig;
  readonly path: string | null;
} {
  const explicit = configPath === null ? null : isAbsolute(configPath) ? configPath : resolve(startDirectory, configPath);
  const path = explicit ?? findConfig(startDirectory);
  if (path === null) return { config: validateUserConfig({}, '<defaults>'), path: null };
  return { config: validateUserConfig(readJsonFile(path), path), path };
}

export function resolveConfig(
  user: UserConfig,
  root: string,
  overrides: { readonly minScore?: number | null } = {},
): ResolvedConfig {
  const minScore = overrides.minScore ?? user.minScore ?? 90;
  const dialects = user.dialects ?? {};
  return {
    version: user.version ?? 1,
    root: root.replaceAll('\\', '/'),
    minScore,
    tolerance: user.tolerance ?? 0.15,
    sources: sourcesWithDialects(user.sources ?? DEFAULT_SOURCES, dialects),
    tests: user.tests ?? DEFAULT_TESTS,
    docs: user.docs ?? DEFAULT_DOCS,
    ignore: user.ignore ?? DEFAULT_IGNORE,
    dialects,
    scopes: user.scopes ?? [],
    rules: user.rules ?? {},
    gates: user.gates ?? {},
    adapters: user.adapters ?? presetAdapters(),
    invariants: user.invariants ?? [],
    customGates: user.customGates ?? [],
    requiredChecks: user.requiredChecks ?? [],
    assurance: user.assurance ?? {},
    pipeline: user.pipeline === undefined ? emptyPipeline() : parsePipeline(user.pipeline),
    maxDuplicateBlockLines: user.maxDuplicateBlockLines ?? 40,
    minimumDuplicateBlockLines: user.minimumDuplicateBlockLines ?? 6,
    report: user.report ?? {},
    explicitRuleIds: Object.keys(user.rules ?? {}),
  };
}

export function resolveRoot(explicit: string | undefined): string {
  const base = explicit === undefined ? process.cwd() : resolve(process.cwd(), explicit);
  return resolve(base).replaceAll('\\', '/');
}
