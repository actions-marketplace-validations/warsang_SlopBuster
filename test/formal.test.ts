import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PIPELINE_CAPABILITIES,
  PIPELINE_MACHINE,
  PIPELINE_STATES,
  evaluatePipeline,
  parsePipeline,
} from '../src/core/pipeline.ts';
import type { PipelineEvent, PipelineExec } from '../src/core/pipeline.ts';
import {
  ASSURANCE_LANES,
  LANE_MACHINE,
  LANE_STATES,
  evaluateAssurance,
  parseAssuranceLanes,
} from '../src/core/assurance.ts';
import type { LaneEvent, LaneState } from '../src/core/assurance.ts';
import { exploreMachine, machineViolations, reachedEveryState } from '../src/core/machine.ts';
import type { Machine, ObservedEdge } from '../src/core/machine.ts';
import { clamp, ruleScore, toPercent, verdictOf, weightedMean } from '../src/core/score.ts';
import { scanSource } from '../src/core/lex.ts';
import type { Dialect, Language, RuleClass } from '../src/core/types.ts';

const LONG_REASON = 'The domain owns no such risk, so this sentence stands in for a written reason.';

type EntryKind = 'absent' | 'waived' | 'debt' | 'evidence';

interface Cell {
  readonly entryKind: EntryKind;
  readonly evidencePresent: boolean;
  readonly checkDeclared: boolean;
  readonly runChecks: boolean;
  readonly execOk: boolean;
  readonly required: boolean;
}

function normalise(cell: Cell): Cell {
  if (cell.entryKind !== 'evidence') {
    return { ...cell, evidencePresent: true, checkDeclared: false, runChecks: false, execOk: true };
  }
  if (!cell.checkDeclared) return { ...cell, runChecks: false, execOk: true };
  if (!cell.runChecks) return { ...cell, execOk: true };
  return cell;
}

const SEED: Cell = {
  entryKind: 'absent',
  evidencePresent: true,
  checkDeclared: false,
  runChecks: false,
  execOk: true,
  required: false,
};

function cellWith(overrides: Partial<Cell>): Cell {
  return normalise({ ...SEED, ...overrides });
}

function pipelineCells(): readonly Cell[] {
  const shapes: readonly Partial<Cell>[] = [
    { entryKind: 'absent' },
    { entryKind: 'waived' },
    { entryKind: 'debt' },
    { entryKind: 'evidence' },
    { entryKind: 'evidence', checkDeclared: true },
    { entryKind: 'evidence', checkDeclared: true, runChecks: true, execOk: true },
    { entryKind: 'evidence', checkDeclared: true, runChecks: true, execOk: false },
    { entryKind: 'evidence', evidencePresent: false },
    { entryKind: 'evidence', evidencePresent: false, checkDeclared: true, runChecks: true },
  ];
  const cells: Cell[] = [];
  for (const required of [false, true]) {
    for (const shape of shapes) cells.push(cellWith({ ...shape, required }));
  }
  return cells;
}

function entryFor(cell: Cell): unknown {
  if (cell.entryKind === 'absent') return undefined;
  if (cell.entryKind === 'waived') return { waived: LONG_REASON };
  if (cell.entryKind === 'debt') return { debt: LONG_REASON };
  return cell.checkDeclared
    ? { evidence: ['artifact.txt'], check: ['check-artifact'] }
    : { evidence: ['artifact.txt'] };
}

interface Evaluated {
  readonly statuses: readonly string[];
  readonly violations: readonly string[];
}

function evaluate(cell: Cell): Evaluated {
  const entries: Record<string, unknown> = {};
  const entry = entryFor(cell);
  if (entry !== undefined) {
    for (const id of PIPELINE_CAPABILITIES) entries[id] = entry;
  }
  const config = parsePipeline({
    ...(cell.required ? { required: [...PIPELINE_CAPABILITIES] } : {}),
    ...entries,
  });
  const exec: PipelineExec = (command) => ({ ok: cell.execOk, output: command.join(' ') });
  const report = evaluatePipeline('/formal', config, {
    runChecks: cell.runChecks,
    exec,
    exists: () => cell.evidencePresent,
  });
  return {
    statuses: report.rows.map((row) => row.status),
    violations: report.violations.map((violation) => violation.message).sort(),
  };
}

function statusOf(cell: Cell): string {
  const evaluated = evaluate(cell);
  const unique = new Set(evaluated.statuses);
  assert.equal(unique.size, 1, 'the state must depend on the entry, not on which capability carries it');
  return evaluated.statuses[0] as string;
}

interface PipelineStep {
  readonly event: PipelineEvent;
  readonly applies: (cell: Cell) => boolean;
  readonly next: (cell: Cell) => Cell;
}

const PIPELINE_STEPS: readonly PipelineStep[] = [
  {
    event: 'evidence-exists',
    applies: (c) => c.entryKind === 'absent',
    next: (c) => cellWith({ ...c, entryKind: 'evidence' }),
  },
  {
    event: 'capability-does-not-apply',
    applies: (c) => c.entryKind === 'absent',
    next: (c) => cellWith({ ...c, entryKind: 'waived' }),
  },
  {
    event: 'work-not-done',
    applies: (c) => c.entryKind === 'absent',
    next: (c) => cellWith({ ...c, entryKind: 'debt' }),
  },
  {
    event: 'check-passes',
    applies: (c) => c.entryKind === 'evidence' && c.checkDeclared,
    next: (c) => cellWith({ ...c, runChecks: true, execOk: true }),
  },
  { event: 'check-fails', applies: (c) => c.runChecks, next: (c) => cellWith({ ...c, execOk: false }) },
  { event: 'check-not-run', applies: (c) => c.runChecks, next: (c) => cellWith({ ...c, runChecks: false }) },
  {
    event: 'evidence-vanished',
    applies: (c) => c.entryKind === 'evidence' && c.evidencePresent,
    next: (c) => cellWith({ ...c, evidencePresent: false }),
  },
  {
    event: 'evidence-restored',
    applies: (c) => c.entryKind === 'evidence' && !c.evidencePresent,
    next: (c) => cellWith({ ...c, evidencePresent: true }),
  },
  { event: 'check-repaired', applies: (c) => c.runChecks && !c.execOk, next: (c) => cellWith({ ...c, execOk: true }) },
  {
    event: 'work-adopted',
    applies: (c) => c.entryKind === 'waived',
    next: (c) => cellWith({ ...c, entryKind: 'evidence' }),
  },
  {
    event: 'work-unblocked',
    applies: (c) => c.entryKind === 'debt',
    next: (c) => cellWith({ ...c, entryKind: 'evidence' }),
  },
];

function pipelineObserved(): readonly ObservedEdge<string>[] {
  const observed: ObservedEdge<string>[] = [];
  for (const cell of pipelineCells()) {
    const before = statusOf(cell);
    for (const step of PIPELINE_STEPS) {
      if (!step.applies(cell)) continue;
      const after = statusOf(step.next(cell));
      if (after === before) continue;
      observed.push({ from: before, to: after, witness: `${step.event} from ${JSON.stringify(cell)}` });
    }
  }
  return observed;
}

test('the pipeline classifier is total over its input space, in every cell', () => {
  for (const cell of pipelineCells()) {
    const evaluated = evaluate(cell);
    assert.equal(evaluated.statuses.length, PIPELINE_CAPABILITIES.length);
    for (const status of evaluated.statuses) {
      assert.ok(
        PIPELINE_STATES.includes(status as (typeof PIPELINE_STATES)[number]),
        `${status} is not one of the six states, for ${JSON.stringify(cell)}`,
      );
    }
  }
});

test('proven means the evidence exists and the check ran and passed, and nothing else does', () => {
  for (const cell of pipelineCells()) {
    const status = statusOf(cell);
    const witness = JSON.stringify(cell);
    if (status === 'proven') {
      assert.ok(cell.entryKind === 'evidence', `proven with no entry: ${witness}`);
      assert.ok(cell.evidencePresent, `proven with evidence missing: ${witness}`);
      assert.ok(cell.checkDeclared, `proven with no check declared: ${witness}`);
      assert.ok(cell.runChecks, `proven by a run that did not run the check: ${witness}`);
      assert.ok(cell.execOk, `proven by a check that failed: ${witness}`);
    }
    if (status === 'broken') {
      assert.ok(cell.entryKind === 'evidence', `broken with no entry: ${witness}`);
      assert.ok(
        !cell.evidencePresent || (cell.checkDeclared && cell.runChecks && !cell.execOk),
        `broken for no reason: ${witness}`,
      );
    }
    if (status === 'scaffolded') {
      assert.ok(cell.entryKind === 'evidence' && cell.evidencePresent, `scaffolded without evidence: ${witness}`);
      assert.ok(
        !(cell.checkDeclared && cell.runChecks),
        `scaffolded while the check both exists and ran: ${witness}`,
      );
    }
    if (status === 'missing') assert.equal(cell.entryKind, 'absent', `missing with an entry: ${witness}`);
    if (status === 'waived') assert.equal(cell.entryKind, 'waived', `waived for another kind: ${witness}`);
    if (status === 'debt') assert.equal(cell.entryKind, 'debt', `debt for another kind: ${witness}`);
  }
});

function owesAnError(cell: Cell, status: string): boolean {
  if (status === 'broken') return true;
  if (!cell.required) return false;
  if (status === 'missing' || status === 'debt') return true;
  return status === 'scaffolded' && !cell.checkDeclared;
}

test('a capability is an error when it is required and unproven, and a broken one is an error regardless', () => {
  for (const cell of pipelineCells()) {
    const evaluated = evaluate(cell);
    const status = statusOf(cell);
    const expected = owesAnError(cell, status) ? PIPELINE_CAPABILITIES.length : 0;
    assert.equal(
      evaluated.violations.length,
      expected,
      `${cell.required ? 'required' : 'optional'} ${status} produced ${evaluated.violations.length} violations`,
    );
  }
});

test('requiring a capability never removes a violation and never removes a message', () => {
  for (const cell of pipelineCells()) {
    const optional = evaluate({ ...cell, required: false }).violations;
    const required = evaluate({ ...cell, required: true }).violations;
    assert.ok(required.length >= optional.length, 'the required run lost a violation');
    for (const message of optional) {
      assert.ok(required.includes(message), `the required run lost: ${message}`);
    }
  }
});

test('a half-present evidence list is broken, and the message names the path that is gone', () => {
  const config = parsePipeline({ required: ['contract'], contract: { evidence: ['kept.txt', 'gone.txt'] } });
  const report = evaluatePipeline('/formal', config, {
    runChecks: true,
    exec: () => ({ ok: true, output: '' }),
    exists: (path) => path !== 'gone.txt',
  });
  assert.equal(report.rows.find((row) => row.id === 'contract')?.status, 'broken');
  assert.equal(report.violations.length, 1);
  assert.match(report.violations[0]?.message ?? '', /gone\.txt/);
  assert.doesNotMatch(report.violations[0]?.message ?? '', /kept\.txt/);
});

test('a lane with half its evidence present is stale and owes one error per missing path', () => {
  const lanes = parseAssuranceLanes({
    fuzz: { evidence: ['kept.txt', 'gone-a.txt', 'gone-b.txt'] },
  });
  const report = evaluateAssurance('/formal', lanes, [], { exists: (path) => path === 'kept.txt' });
  assert.deepEqual(report.stale, ['fuzz']);
  assert.deepEqual(report.satisfied, []);
  assert.equal(report.violations.filter((violation) => violation.file !== 'slopbuster.config.json').length, 2);
});

test('the classifier is a function: the same cell twice gives the same answer', () => {
  for (const cell of pipelineCells()) {
    assert.deepEqual(evaluate(cell), evaluate(cell), `nondeterministic for ${JSON.stringify(cell)}`);
  }
});

test('every arrow the machine draws happens, and no arrow happens that it does not draw', () => {
  const observed = pipelineObserved();
  assert.deepEqual(machineViolations(PIPELINE_MACHINE, observed), []);
  assert.deepEqual(reachedEveryState(PIPELINE_MACHINE, observed), [], 'a state no cell reaches is decoration');
});

test('the explorer finds what it claims to find, including the three ways a machine lies', () => {
  const healthy: Machine<'a' | 'b', 'go'> = {
    id: 'healthy',
    initial: 'a',
    states: ['a', 'b'],
    transitions: [{ from: 'a', event: 'go', to: 'b' }],
  };
  assert.deepEqual(machineViolations(healthy, [{ from: 'a', to: 'b', witness: 'go' }]), []);
  assert.deepEqual(exploreMachine(healthy).terminal, ['b']);

  const unreachable: Machine<'a' | 'b' | 'c', 'go'> = { ...healthy, states: ['a', 'b', 'c'] };
  assert.deepEqual(
    machineViolations(unreachable, [{ from: 'a', to: 'b', witness: 'go' }]).map((entry) => entry.kind),
    ['unreachable-state'],
  );

  const deadArrow: Machine<'a' | 'b' | 'c', 'go'> = {
    ...unreachable,
    transitions: [
      { from: 'a', event: 'go', to: 'b' },
      { from: 'b', event: 'go', to: 'c' },
    ],
  };
  assert.deepEqual(
    machineViolations(deadArrow, [{ from: 'a', to: 'b', witness: 'go' }]).map((entry) => entry.kind),
    ['unrealised-transition'],
  );

  assert.ok(
    machineViolations(healthy, [{ from: 'b', to: 'a', witness: 'back' }]).some(
      (entry) => entry.kind === 'undeclared-transition',
    ),
  );

  const forks: Machine<'a' | 'b' | 'c', 'go'> = {
    ...deadArrow,
    transitions: [
      { from: 'a', event: 'go', to: 'b' },
      { from: 'a', event: 'go', to: 'c' },
    ],
  };
  assert.ok(machineViolations(forks, []).some((entry) => entry.kind === 'nondeterministic'));

  const stray: Machine<'a' | 'b' | 'z', 'go'> = {
    id: 'stray',
    initial: 'a',
    states: ['a', 'b'],
    transitions: [{ from: 'a', event: 'go', to: 'z' }],
  };
  assert.ok(machineViolations(stray, []).some((entry) => entry.kind === 'unknown-state'));
});

type AdapterState = 'none' | 'configured' | 'unconfigured';

interface LaneCell {
  readonly laneKind: 'absent' | 'waived' | 'debt' | 'evidence';
  readonly evidencePresent: boolean;
  readonly adapter: AdapterState;
}

function laneCells(): readonly LaneCell[] {
  const cells: LaneCell[] = [{ laneKind: 'absent', evidencePresent: true, adapter: 'none' }];
  for (const evidencePresent of [true, false]) {
    for (const adapter of ['none', 'configured', 'unconfigured'] as const) {
      cells.push({ laneKind: 'evidence', evidencePresent, adapter });
    }
  }
  cells.push({ laneKind: 'waived', evidencePresent: true, adapter: 'none' });
  cells.push({ laneKind: 'debt', evidencePresent: true, adapter: 'none' });
  return cells;
}

function laneEntry(cell: LaneCell): unknown {
  if (cell.laneKind === 'absent') return undefined;
  if (cell.laneKind === 'waived') return { waived: LONG_REASON };
  if (cell.laneKind === 'debt') return { debt: LONG_REASON };
  return cell.adapter === 'none'
    ? { evidence: ['lane-artifact.txt'] }
    : { evidence: ['lane-artifact.txt'], adapter: 'lane-adapter' };
}

interface LaneEvaluated {
  readonly bucket: LaneState;
  readonly violations: readonly string[];
  readonly buckets: readonly (readonly string[])[];
}

const BUCKET_NAMES: readonly LaneState[] = ['satisfied', 'stale', 'waived', 'debt', 'missing'];

function evaluateLane(cell: LaneCell, lane: string): LaneEvaluated {
  const raw: Record<string, unknown> = {};
  for (const id of ASSURANCE_LANES) {
    const entry = id === lane ? laneEntry(cell) : { evidence: ['lane-artifact.txt'] };
    if (entry !== undefined) raw[id] = entry;
  }
  const report = evaluateAssurance('/formal', parseAssuranceLanes(raw), cell.adapter === 'configured' ? ['lane-adapter'] : [], {
    exists: () => cell.evidencePresent,
  });
  const buckets = [
    report.satisfied as readonly string[],
    report.stale as readonly string[],
    report.waived as readonly string[],
    report.debt as readonly string[],
    report.missing as readonly string[],
  ];
  const index = buckets.findIndex((bucket) => bucket.includes(lane));
  return {
    bucket: index === -1 ? 'missing' : (BUCKET_NAMES[index] as LaneState),
    violations: report.violations
      .map((violation) => violation.message)
      .filter((message) => message.startsWith(`the ${lane} lane`)),
    buckets,
  };
}

interface LaneStep {
  readonly event: LaneEvent;
  readonly applies: (cell: LaneCell) => boolean;
  readonly next: (cell: LaneCell) => LaneCell;
}

const EVIDENCE_CELL: Pick<LaneCell, 'laneKind' | 'evidencePresent' | 'adapter'> = {
  laneKind: 'evidence',
  evidencePresent: true,
  adapter: 'configured',
};

const LANE_STEPS: readonly LaneStep[] = [
  {
    event: 'evidence-exists',
    applies: (c) => c.laneKind === 'absent',
    next: (c) => ({ ...c, ...EVIDENCE_CELL }),
  },
  {
    event: 'capability-does-not-apply',
    applies: (c) => c.laneKind === 'absent',
    next: (c) => ({ ...c, laneKind: 'waived' }),
  },
  { event: 'work-not-done', applies: (c) => c.laneKind === 'absent', next: (c) => ({ ...c, laneKind: 'debt' }) },
  {
    event: 'adapter-not-configured',
    applies: (c) => c.laneKind === 'evidence' && c.adapter === 'configured',
    next: (c) => ({ ...c, adapter: 'unconfigured' }),
  },
  {
    event: 'adapter-configured',
    applies: (c) => c.laneKind === 'evidence' && c.adapter === 'unconfigured',
    next: (c) => ({ ...c, adapter: 'configured' }),
  },
  {
    event: 'evidence-vanished',
    applies: (c) => c.laneKind === 'evidence' && c.evidencePresent,
    next: (c) => ({ ...c, evidencePresent: false }),
  },
  {
    event: 'evidence-restored',
    applies: (c) => c.laneKind === 'evidence' && !c.evidencePresent,
    next: (c) => ({ ...c, evidencePresent: true }),
  },
  {
    event: 'work-adopted',
    applies: (c) => c.laneKind === 'waived',
    next: (c) => ({ ...c, ...EVIDENCE_CELL }),
  },
  {
    event: 'work-unblocked',
    applies: (c) => c.laneKind === 'debt',
    next: (c) => ({ ...c, ...EVIDENCE_CELL }),
  },
];

test('every lane is in exactly one bucket, in every cell, and the buckets are the lanes', () => {
  for (const cell of laneCells()) {
    for (const lane of ASSURANCE_LANES) {
      const evaluated = evaluateLane(cell, lane);
      const seen = evaluated.buckets.reduce<readonly string[]>((all, bucket) => [...all, ...bucket], []);
      assert.deepEqual(
        [...seen].sort(),
        [...ASSURANCE_LANES].sort(),
        `the buckets are not a partition for ${lane} in ${JSON.stringify(cell)}`,
      );
      assert.ok(LANE_STATES.includes(evaluated.bucket), `${evaluated.bucket} is not a lane state`);
    }
  }
});

test('a lane counted as satisfied has every file it names on disk and an adapter that exists', () => {
  for (const cell of laneCells()) {
    for (const lane of ASSURANCE_LANES) {
      const evaluated = evaluateLane(cell, lane);
      if (evaluated.bucket === 'satisfied') {
        assert.ok(cell.laneKind === 'evidence', `${lane} satisfied without an entry`);
        assert.ok(cell.evidencePresent, `${lane} satisfied while its evidence is gone`);
        assert.ok(cell.adapter !== 'unconfigured', `${lane} satisfied while its adapter is not configured`);
        assert.deepEqual(evaluated.violations, [], `${lane} satisfied and reported ${evaluated.violations.length}`);
      }
      if (evaluated.bucket === 'stale') {
        assert.ok(evaluated.violations.length > 0, `${lane} went stale and said nothing`);
      }
      if (evaluated.bucket === 'waived' || evaluated.bucket === 'debt') {
        assert.deepEqual(evaluated.violations, [], `${lane} is answered and still reported an error`);
      }
      if (evaluated.bucket === 'missing') {
        assert.equal(evaluated.violations.length, 1, `${lane} is unclassified and owes exactly one question`);
        assert.match(evaluated.violations[0] ?? '', /not classified/);
      }
    }
  }
});

test('the lane arrows happen, and the machine names every one of them', () => {
  const observed: ObservedEdge<string>[] = [];
  for (const cell of laneCells()) {
    const before = evaluateLane(cell, 'fuzz').bucket;
    for (const step of LANE_STEPS) {
      if (!step.applies(cell)) continue;
      const after = evaluateLane(step.next(cell), 'fuzz').bucket;
      if (after === before) continue;
      observed.push({ from: before, to: after, witness: `${step.event} from ${JSON.stringify(cell)}` });
    }
  }
  assert.deepEqual(machineViolations(LANE_MACHINE, observed), []);
  assert.deepEqual(reachedEveryState(LANE_MACHINE, observed), []);
});

const CLASSES: readonly RuleClass[] = ['zero-tolerance', 'budgeted', 'advisory'];

test('a clean file scores one, a worse count never scores better, and nothing leaves the unit interval', () => {
  for (const ruleClass of CLASSES) {
    for (let budget = 0; budget <= 24; budget += 1) {
      assert.equal(ruleScore(ruleClass, 0, budget), 1, `${ruleClass} with a zero count scored below one`);
      for (let count = 0; count <= 24; count += 1) {
        const score = ruleScore(ruleClass, count, budget);
        assert.ok(score >= 0 && score <= 1, `${ruleClass} at ${count}/${budget} scored ${score}`);
        assert.ok(ruleScore(ruleClass, count + 1, budget) <= score, `${ruleClass} improved as the count grew`);
      }
    }
  }
});

test('a weighted mean stays in bounds and does not care what order it is given the items in', () => {
  for (const items of [
    [{ score: 0, weight: 1 }, { score: 1, weight: 1 }],
    [{ score: 0.25, weight: 3 }, { score: 0.75, weight: 1 }, { score: 1, weight: 0 }],
    [{ score: 1, weight: 0 }],
  ]) {
    const mean = weightedMean(items);
    assert.ok(mean >= 0 && mean <= 1, `weighted mean ${mean} left the unit interval`);
    const reversed = [...items].reverse();
    const permuted = [reversed[0], reversed[2], reversed[1]].filter((item) => item !== undefined);
    assert.equal(mean, weightedMean(permuted), 'the weighted mean depends on the order of the items');
  }
  assert.equal(weightedMean([]), 1, 'nothing measured is a clean score, not a zero');
});

test('the reported percentage is a percentage, and a better ratio never reports lower', () => {
  let previous = -1;
  for (let ratio = 0; ratio <= 1.0001; ratio += 0.01) {
    const percent = toPercent(ratio);
    assert.ok(percent >= 0 && percent <= 100, `${ratio} reported as ${percent}`);
    assert.ok(percent >= previous, 'a better ratio reported a lower percentage');
    previous = percent;
  }
  assert.equal(toPercent(-3), 0);
  assert.equal(toPercent(4), 100);
  assert.equal(clamp(Number.NaN, 7, 9), 7);
});

test('a verdict only improves as the score rises, and a failure is never a pass', () => {
  for (let score = 0; score <= 100; score += 1) {
    const failing = verdictOf({ score, minScore: 90, failing: true, warned: false });
    assert.equal(failing, 'fail');
    for (const warned of [false, true]) {
      const verdict = verdictOf({ score, minScore: 90, failing: false, warned });
      if (score < 90) assert.equal(verdict, 'fail');
      else assert.equal(verdict, warned ? 'warn' : 'pass');
      if (score < 100) {
        const higher = verdictOf({ score: score + 1, minScore: 90, failing: false, warned });
        assert.ok(verdictRank(higher) >= verdictRank(verdict), `a higher score returned ${higher}`);
      }
    }
  }
});

function verdictRank(verdict: 'pass' | 'warn' | 'fail'): number {
  if (verdict === 'pass') return 2;
  if (verdict === 'warn') return 1;
  return 0;
}

const HOSTILE: readonly string[] = [
  '',
  '\n\n\n',
  'const a = "unterminated\n',
  '/* never closed\nand the file ends',
  'const re = /[/]/g;\nconst s = `a ${b} c`;\n',
  'text\r\nwith\r\ncrlf\r\n',
  '# hash comment in ts\nconst a = 1;\n',
  'x = "\u00e9\u00e8\u00ea";\n// caf\u00e9\n',
  "'''\nunclosed docstring\n",
  'a'.repeat(4000),
  '\u0000\u0001\u0002',
  'switch (a) { case 1: break; }\n// trailing comment',
];

test('masking preserves the length and every newline, on every dialect and every hostile input', () => {
  const dialects: readonly (readonly [Language, Dialect])[] = [
    ['ts', 'c-like'],
    ['py', 'python'],
    ['sh', 'hash'],
    ['json', 'c-like'],
    ['md', 'prose'],
  ];
  for (const [language, dialect] of dialects) {
    for (const text of HOSTILE) {
      const scan = scanSource(text, language, dialect);
      assert.equal(scan.masked.length, text.length, `${dialect} changed the length of ${JSON.stringify(text)}`);
      assert.equal(
        scan.masked.split('\n').length,
        text.split('\n').length,
        `${dialect} changed the line count of ${JSON.stringify(text)}`,
      );
      const lines = text.split('\n').length;
      for (const comment of scan.comments) {
        assert.ok(comment.line >= 1 && comment.line <= lines, `a comment landed on line ${comment.line}`);
        assert.ok(comment.column >= 1, `a comment landed at column ${comment.column}`);
      }
      for (const segment of scan.strings) {
        assert.ok(segment.line >= 1 && segment.line <= lines, `a string landed on line ${segment.line}`);
      }
    }
  }
});
