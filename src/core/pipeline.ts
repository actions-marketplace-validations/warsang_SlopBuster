import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError } from './errors.ts';
import { runExec } from './exec.ts';
import { CONFIG_FILENAME } from './literals.ts';
import type {
  PipelineCapability,
  PipelineConfig,
  PipelineEntry,
  PipelineStatus,
  RatchetViolation,
} from './types.ts';
import type { Machine } from './machine.ts';

export const PIPELINE_CAPABILITIES: readonly PipelineCapability[] = [
  'planning',
  'policy',
  'tooling',
  'contract',
  'webui',
  'ontology',
  'statechart',
  'properties',
  'fuzz',
  'mutation',
  'dst',
  'model',
  'chaos',
  'inventory',
];

export const CAPABILITY_QUESTIONS: Readonly<Record<PipelineCapability, string>> = {
  planning: 'Is a change argued before it is written, reviewed by a context that did not write it, and closed once it is built?',
  policy: 'Does this project have rules of its own, checked the same way as the built-in ones?',
  tooling: 'Do the language linters, type checkers and secret scanners run on every change?',
  contract: 'Can the frontend and the backend disagree about a field without anything failing?',
  webui: 'Can every flow the interface offers survive a click by something that did not write it, and does a change show the flow it added working?',
  ontology: 'Are the domain concepts written down once, and checked against the code that claims them?',
  statechart: 'Does a stateful feature have a model, and do the tests walk the model rather than the code?',
  properties: 'Does every law this code claims hold on the whole domain, or only on the example someone typed?',
  model: 'Does the durable lifecycle hold its invariant under every interleaving, or only the happy path?',
  fuzz: 'What happens to the parser when the input is hostile rather than typical?',
  mutation: 'Would a wrong line make a test fail, or does the suite pass on anything?',
  dst: 'Does the system still behave when the clock, the scheduler and the network misbehave?',
  chaos: 'What does the system do when a dependency it assumes is present is not?',
  inventory: 'Is every concept the project claims to handle actually covered by something checkable?',
};

export const CAPABILITY_ARTIFACTS: Readonly<Record<PipelineCapability, string>> = {
  planning: 'the vendored review protocol, plus a record per risky change carrying its diagram and its closing pass',
  policy: 'a config of project rules and the fixtures that prove each one fires',
  tooling: 'adapter entries for the language tools, and a clean run of each',
  contract: 'a schema or generated client the backend owns and the frontend compiles against',
  webui: 'a browser suite over the flows, a recording harness, and the flows each change drove',
  ontology: 'a glossary file and the invariant rules that read it',
  statechart: 'a machine definition and the generated or hand-written transition tests',
  properties: 'a property suite over the pure core, the domain it quantifies written down, and a run of it in the gate',
  model: 'a model file, a bounded search that finished, and a check that the code still follows it',
  fuzz: 'a property test file and a fuzz target over the parser boundary',
  mutation: 'a mutation config with a floor, and the score it reports',
  dst: 'a simulation harness that owns the clock, the scheduler and the network',
  chaos: 'a fault-injection suite that removes each dependency and asserts behaviour',
  inventory: 'the ledger pairing each concept with the check that covers it',
};

const STATUS_NAMES: Readonly<Record<PipelineStatus, true>> = {
  missing: true,
  scaffolded: true,
  proven: true,
  broken: true,
  debt: true,
  waived: true,
};

export const PIPELINE_STATES: readonly PipelineStatus[] = Object.keys(STATUS_NAMES) as PipelineStatus[];

export type PipelineEvent =
  | 'evidence-exists'
  | 'capability-does-not-apply'
  | 'work-not-done'
  | 'check-passes'
  | 'check-fails'
  | 'check-not-run'
  | 'evidence-vanished'
  | 'evidence-restored'
  | 'check-repaired'
  | 'work-adopted'
  | 'work-unblocked';

export const PIPELINE_MACHINE: Machine<PipelineStatus, PipelineEvent> = {
  id: 'pipeline',
  initial: 'missing',
  states: PIPELINE_STATES,
  transitions: [
    { from: 'missing', event: 'evidence-exists', to: 'scaffolded' },
    { from: 'missing', event: 'capability-does-not-apply', to: 'waived' },
    { from: 'missing', event: 'work-not-done', to: 'debt' },
    { from: 'scaffolded', event: 'check-passes', to: 'proven' },
    { from: 'scaffolded', event: 'check-fails', to: 'broken' },
    { from: 'proven', event: 'check-not-run', to: 'scaffolded' },
    { from: 'proven', event: 'evidence-vanished', to: 'broken' },
    { from: 'proven', event: 'check-fails', to: 'broken' },
    { from: 'broken', event: 'evidence-restored', to: 'scaffolded' },
    { from: 'broken', event: 'check-repaired', to: 'proven' },
    { from: 'waived', event: 'work-adopted', to: 'scaffolded' },
    { from: 'debt', event: 'work-unblocked', to: 'scaffolded' },
  ],
};

const MIN_REASON_WORDS = 8;

const CONFIG_FILE = CONFIG_FILENAME;

function wordCount(sentence: string): number {
  return sentence.trim().split(/\s+/).filter(Boolean).length;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function reasonOf(value: unknown, where: string, hint: string): string {
  if (typeof value !== 'string' || wordCount(value) < MIN_REASON_WORDS || !value.trim().endsWith('.')) {
    throw new ConfigError(`${where} must be a sentence of at least ${MIN_REASON_WORDS} words ending in a full stop`, hint);
  }
  return value;
}

function stringArray(value: unknown, where: string): readonly string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ConfigError(`${where} must be a non-empty array of strings`);
  }
  return value.map((entry, index) => {
    if (typeof entry !== 'string' || entry.trim() === '') {
      throw new ConfigError(`${where}[${index}] must be a non-empty string`);
    }
    return entry;
  });
}

export function emptyPipeline(): PipelineConfig {
  return { required: [], entries: {} };
}

export function parsePipeline(raw: unknown): PipelineConfig {
  if (raw === undefined) return emptyPipeline();
  if (!isRecord(raw)) throw new ConfigError('pipeline must be an object of capability -> entry');
  const entries: Record<string, PipelineEntry> = {};
  let required: PipelineCapability[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith('_')) continue;
    if (key === 'required') {
      const list = stringArray(value, 'pipeline.required');
      required = list.map((id) => {
        if (!PIPELINE_CAPABILITIES.includes(id as PipelineCapability)) {
          throw new ConfigError(
            `pipeline.required: ${id} is not a capability`,
            `the capabilities are ${PIPELINE_CAPABILITIES.join(', ')}`,
          );
        }
        return id as PipelineCapability;
      });
      continue;
    }
    if (!PIPELINE_CAPABILITIES.includes(key as PipelineCapability)) {
      throw new ConfigError(
        `pipeline.${key}: ${key} is not a capability`,
        `the capabilities are ${PIPELINE_CAPABILITIES.join(', ')}; a new capability is a change to the tool, not to one config`,
      );
    }
    const where = `pipeline.${key}`;
    if (!isRecord(value)) throw new ConfigError(`${where} must be an object`);
    const keys = Object.keys(value).filter((entry) => !entry.startsWith('_'));
    if (keys.includes('waived') && keys.includes('debt')) {
      throw new ConfigError(
        `${where} is both waived and debt`,
        'a waiver says the capability does not apply here; debt says it does and the work is not done. Pick one.',
      );
    }
    if ('debt' in value) {
      entries[key] = {
        kind: 'debt',
        reason: reasonOf(value['debt'], `${where}.debt`, 'name the work this needs and the thing that blocks it'),
      };
      continue;
    }
    if ('waived' in value) {
      entries[key] = {
        kind: 'waived',
        reason: reasonOf(
          value['waived'],
          `${where}.waived`,
          'a waiver claims the capability does not apply; say why in one readable sentence',
        ),
      };
      continue;
    }
    const evidence = stringArray(value['evidence'], `${where}.evidence`);
    const check = value['check'] === undefined ? undefined : stringArray(value['check'], `${where}.check`);
    entries[key] = { kind: 'evidence', evidence, check };
  }
  return { required, entries: entries as PipelineConfig['entries'] };
}

export interface PipelineRow {
  readonly id: PipelineCapability;
  readonly status: PipelineStatus;
  readonly detail: string;
}

export interface PipelineReport {
  readonly rows: readonly PipelineRow[];
  readonly violations: readonly RatchetViolation[];
}

export type PipelineExec = (command: readonly string[], root: string) => { readonly ok: boolean; readonly output: string };

function defaultExec(command: readonly string[], root: string): { readonly ok: boolean; readonly output: string } {
  const [binary, ...args] = command;
  if (binary === undefined) return { ok: false, output: 'the check has no command' };
  const result = runExec({ command: binary, args, timeoutMs: 900_000 }, root);
  const output = result.missing === true ? `command not found: ${binary}` : (result.stderr.trim() || result.stdout.trim());
  return { ok: result.ok, output: output.split('\n')[0] ?? '' };
}

export interface EvaluatePipelineOptions {
  readonly runChecks: boolean;
  readonly exec?: PipelineExec | undefined;
  readonly exists?: ((path: string) => boolean) | undefined;
}

interface ClassifyInput {
  readonly id: PipelineCapability;
  readonly root: string;
  readonly entry: PipelineEntry | undefined;
  readonly required: ReadonlySet<PipelineCapability>;
  readonly runChecks: boolean;
  readonly exec: PipelineExec;
  readonly exists: (path: string) => boolean;
}

interface Classified {
  readonly row: PipelineRow;
  readonly violation: RatchetViolation | null;
}

function requiredButEmpty(id: PipelineCapability, reason: string): RatchetViolation {
  return {
    rule: 'pipeline',
    file: CONFIG_FILE,
    severity: 'error',
    kind: 'new',
    message:
      `the ${id} capability is required and ${reason}, so nothing proves it exists. ` +
      `It needs ${CAPABILITY_ARTIFACTS[id]}, declared under "pipeline" with evidence and a check.`,
  };
}

function classifyCapability(input: ClassifyInput): Classified {
  const { id, root, entry, required, runChecks, exec, exists } = input;
  const row = (status: PipelineStatus, detail: string): PipelineRow => ({ id, status, detail });

  if (entry === undefined) {
    const detail = `not classified. It asks: ${CAPABILITY_QUESTIONS[id]}`;
    return { row: row('missing', detail), violation: required.has(id) ? requiredButEmpty(id, 'not classified') : null };
  }
  if (entry.kind === 'waived') return { row: row('waived', entry.reason), violation: null };
  if (entry.kind === 'debt') {
    const violation: RatchetViolation | null = required.has(id)
      ? {
          rule: 'pipeline',
          file: CONFIG_FILE,
          severity: 'error',
          kind: 'new',
          message: `the ${id} capability is required and carried as debt: ${entry.reason}`,
        }
      : null;
    return { row: row('debt', entry.reason), violation };
  }
  const missing = entry.evidence.filter((path) => !exists(path));
  if (missing.length > 0) {
    const gone = missing.join(', ');
    return {
      row: row('broken', `evidence is gone: ${gone}`),
      violation: {
        rule: 'pipeline',
        file: missing[0] ?? CONFIG_FILE,
        severity: 'error',
        kind: 'stale',
        message: `the ${id} capability names ${gone} as its evidence, and that path does not exist.`,
      },
    };
  }
  const artifact = entry.evidence.join(', ');
  if (entry.check === undefined) {
    const detail = `${artifact} exists, and no check is declared, so nothing shows it works`;
    const violation: RatchetViolation | null = required.has(id)
      ? requiredButEmpty(id, 'only scaffolded')
      : null;
    return { row: row('scaffolded', detail), violation };
  }
  if (!runChecks) {
    return { row: row('scaffolded', `${artifact} exists; the check was not run in this pass`), violation: null };
  }
  const outcome = exec(entry.check, root);
  if (outcome.ok) {
    return { row: row('proven', `${artifact} · check passed: ${entry.check.join(' ')}`), violation: null };
  }
  return {
    row: row('broken', `${artifact} · check failed: ${outcome.output}`),
    violation: {
      rule: 'pipeline',
      file: CONFIG_FILE,
      severity: 'error',
      kind: 'stale',
      message: `the ${id} capability declares the check "${entry.check.join(' ')}" and it failed: ${outcome.output}`,
    },
  };
}

export function evaluatePipeline(
  root: string,
  config: PipelineConfig,
  options: EvaluatePipelineOptions,
): PipelineReport {
  const exec = options.exec ?? defaultExec;
  const exists = options.exists ?? ((path: string): boolean => existsSync(join(root, path)));
  const required = new Set(config.required);
  const rows: PipelineRow[] = [];
  const violations: RatchetViolation[] = [];

  for (const id of PIPELINE_CAPABILITIES) {
    const classified = classifyCapability({
      id,
      root,
      entry: config.entries[id],
      required,
      runChecks: options.runChecks,
      exec,
      exists,
    });
    rows.push(classified.row);
    if (classified.violation !== null) violations.push(classified.violation);
  }
  return { rows, violations };
}
