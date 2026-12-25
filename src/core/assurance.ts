import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError } from './errors.ts';
import type { Machine } from './machine.ts';
import { CONFIG_FILENAME } from './literals.ts';
import type {
  AdapterSpec,
  AssuranceLane,
  AssuranceLaneEntry,
  AssuranceLanes,
  RatchetViolation,
} from './types.ts';

export const ASSURANCE_LANES: readonly AssuranceLane[] = [
  'mutation',
  'fuzz',
  'properties',
  'model',
  'dst',
  'chaos',
  'inventory',
];

export const LANE_QUESTIONS: Readonly<Record<AssuranceLane, string>> = {
  mutation: 'Would a wrong line make a test fail, or does the suite pass on anything?',
  fuzz: 'What happens to the parser when the input is hostile rather than typical?',
  properties: 'Does every law this code claims hold on its whole domain, or only on the example someone typed?',
  model: 'Does the durable lifecycle hold its invariant under interleaving, or only in the happy path?',
  dst: 'Does the system still behave when the clock, the scheduler and the network misbehave?',
  chaos: 'What does the system do when a dependency it assumes is present is not?',
  inventory: 'Is every concept the project claims to handle actually covered by something checkable?',
};

export type LaneState = 'missing' | 'waived' | 'debt' | 'satisfied' | 'stale';

const LANE_STATE_NAMES: Readonly<Record<LaneState, true>> = {
  missing: true,
  waived: true,
  debt: true,
  satisfied: true,
  stale: true,
};

export const LANE_STATES: readonly LaneState[] = Object.keys(LANE_STATE_NAMES) as LaneState[];

export type LaneEvent =
  | 'evidence-exists'
  | 'capability-does-not-apply'
  | 'work-not-done'
  | 'evidence-vanished'
  | 'adapter-not-configured'
  | 'adapter-configured'
  | 'evidence-restored'
  | 'work-adopted'
  | 'work-unblocked';

export const LANE_MACHINE: Machine<LaneState, LaneEvent> = {
  id: 'assurance',
  initial: 'missing',
  states: LANE_STATES,
  transitions: [
    { from: 'missing', event: 'evidence-exists', to: 'satisfied' },
    { from: 'missing', event: 'capability-does-not-apply', to: 'waived' },
    { from: 'missing', event: 'work-not-done', to: 'debt' },
    { from: 'satisfied', event: 'evidence-vanished', to: 'stale' },
    { from: 'satisfied', event: 'adapter-not-configured', to: 'stale' },
    { from: 'stale', event: 'evidence-restored', to: 'satisfied' },
    { from: 'stale', event: 'adapter-configured', to: 'satisfied' },
    { from: 'waived', event: 'work-adopted', to: 'satisfied' },
    { from: 'debt', event: 'work-unblocked', to: 'satisfied' },
  ],
};

export function configuredAdapterIds(adapters: readonly AdapterSpec[]): readonly string[] {
  return adapters.filter((adapter) => adapter.enabled).map((adapter) => adapter.id);
}

const MIN_REASON_WORDS = 8;

const CONFIG_FILE = CONFIG_FILENAME;

export const WAIVER_DRIFT_NOTE =
  'a waived lane is not re-examined on each run: only evidence is checked for existence. Re-read your ' +
  'waivers when the code under them changes, because nothing here can tell that the risk arrived. ' +
  '`slopbuster sweep` shows which waived lanes the tree still carries signals for.';

function wordCount(sentence: string): number {
  return sentence.trim().split(/\s+/).filter(Boolean).length;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseAssuranceLanes(raw: unknown): AssuranceLanes {
  if (raw === undefined) return {};
  if (!isRecord(raw)) throw new ConfigError('assurance must be an object of lane -> entry');
  const lanes: Record<string, AssuranceLaneEntry> = {};
  for (const [lane, entry] of Object.entries(raw)) {
    const where = `assurance.${lane}`;
    if (lane.startsWith('_')) continue;
    if (!ASSURANCE_LANES.includes(lane as AssuranceLane)) {
      throw new ConfigError(
        `${where}: ${lane} is not an assurance lane`,
        `the lanes are ${ASSURANCE_LANES.join(', ')}; a new lane is a change to the tool, not to one config`,
      );
    }
    if (!isRecord(entry)) throw new ConfigError(`${where} must be an object`);
    const keys = Object.keys(entry).filter((key) => !key.startsWith('_'));
    if ((keys.includes('waived') || keys.includes('debt')) && keys.length > 1) {
      throw new ConfigError(
        `${where} declares more than one state`,
        'a lane is satisfied, waived, or recorded as debt; claiming two hides which one is true',
      );
    }
    if (keys.includes('waived') && keys.includes('debt')) {
      throw new ConfigError(
        `${where} is both waived and debt`,
        'a waiver says the risk does not apply here; debt says it does and the work is not done. Pick one.',
      );
    }
    if ('debt' in entry) {
      const reason = entry['debt'];
      if (typeof reason !== 'string' || wordCount(reason) < MIN_REASON_WORDS || !reason.trim().endsWith('.')) {
        throw new ConfigError(
          `${where}.debt must be a sentence of at least ${MIN_REASON_WORDS} words ending in a full stop`,
          'debt is a lane whose risk does apply and whose work is not done; name the work and the blocker',
        );
      }
      lanes[lane] = { id: lane as AssuranceLane, kind: 'debt', reason };
      continue;
    }
    if ('waived' in entry) {
      const reason = entry['waived'];
      if (typeof reason !== 'string' || wordCount(reason) < MIN_REASON_WORDS || !reason.trim().endsWith('.')) {
        throw new ConfigError(
          `${where}.waived must be a sentence of at least ${MIN_REASON_WORDS} words ending in a full stop`,
          'a waiver is a claim that this risk does not apply; say why in one readable sentence',
        );
      }
      lanes[lane] = { id: lane as AssuranceLane, kind: 'waived', reason };
      continue;
    }
    const evidence = entry['evidence'];
    if (!Array.isArray(evidence) || evidence.length === 0) {
      throw new ConfigError(`${where}.evidence must be a non-empty array of paths`);
    }
    const adapter = entry['adapter'];
    if (adapter !== undefined && typeof adapter !== 'string') {
      throw new ConfigError(`${where}.adapter must be an adapter id`);
    }
    lanes[lane] = {
      id: lane as AssuranceLane,
      kind: 'satisfied',
      evidence: evidence.map((path) => {
        if (typeof path !== 'string' || path.trim() === '') {
          throw new ConfigError(`${where}.evidence holds a non-string entry`);
        }
        return path;
      }),
      adapter,
    };
  }
  return lanes as AssuranceLanes;
}

export interface AssuranceReport {
  readonly violations: readonly RatchetViolation[];
  readonly waived: readonly AssuranceLane[];
  readonly debt: readonly AssuranceLane[];
  readonly satisfied: readonly AssuranceLane[];
  readonly stale: readonly AssuranceLane[];
  readonly missing: readonly AssuranceLane[];
  readonly drift: string;
}

export interface EvaluateAssuranceOptions {
  readonly exists?: ((path: string) => boolean) | undefined;
}

export function evaluateAssurance(
  root: string,
  lanes: AssuranceLanes,
  adapterIds: readonly string[],
  options: EvaluateAssuranceOptions = {},
): AssuranceReport {
  const exists = options.exists ?? ((path: string): boolean => existsSync(join(root, path)));
  const violations: RatchetViolation[] = [];
  const waived: AssuranceLane[] = [];
  const debt: AssuranceLane[] = [];
  const satisfied: AssuranceLane[] = [];
  const stale: AssuranceLane[] = [];
  const missing: AssuranceLane[] = [];

  for (const lane of ASSURANCE_LANES) {
    const entry = lanes[lane];
    if (entry === undefined) {
      missing.push(lane);
      violations.push({
        rule: 'assurance',
        file: CONFIG_FILE,
        severity: 'error',
        kind: 'new',
        message:
          `the ${lane} lane is not classified. It asks: ${LANE_QUESTIONS[lane]} ` +
          'Answer it with evidence or waive it with a reason; silence is the one answer that is not allowed.',
      });
      continue;
    }
    if (entry.kind === 'waived') {
      waived.push(lane);
      continue;
    }
    if (entry.kind === 'debt') {
      debt.push(lane);
      continue;
    }
    let whole = true;
    for (const path of entry.evidence) {
      if (exists(path)) continue;
      whole = false;
      violations.push({
        rule: 'assurance',
        file: path,
        severity: 'error',
        kind: 'stale',
        message: `the ${lane} lane names ${path} as its evidence, and that file is gone. A lane whose evidence disappeared is a claim nobody checks.`,
      });
    }
    if (entry.adapter !== undefined && !adapterIds.includes(entry.adapter)) {
      whole = false;
      violations.push({
        rule: 'assurance',
        file: CONFIG_FILE,
        severity: 'error',
        kind: 'stale',
        message: `the ${lane} lane names the adapter ${entry.adapter}, which is not configured. Nothing would run.`,
      });
    }
    if (whole) satisfied.push(lane);
    else stale.push(lane);
  }
  return { violations, waived, debt, satisfied, stale, missing, drift: WAIVER_DRIFT_NOTE };
}
