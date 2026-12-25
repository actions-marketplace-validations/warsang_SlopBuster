import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSURANCE_LANES,
  configuredAdapterIds,
  evaluateAssurance,
  parseAssuranceLanes,
} from '../src/core/assurance.ts';
import { ConfigError } from '../src/core/errors.ts';
import { runEngine } from '../src/core/engine.ts';
import { resolveConfig, validateUserConfig } from '../src/core/config.ts';
import type { AdapterSpec, RunResult } from '../src/core/types.ts';
import { createRepo, removeRepo } from './helpers.ts';

const STRIKER: AdapterSpec = {
  id: 'stryker',
  title: 'mutation score',
  detect: [],
  command: 'stryker',
  args: ['run'],
  parse: 'exit',
  weight: 2,
  blocking: true,
  enabled: true,
  timeoutMs: 60_000,
  tier: 'deep',
};

const GOOD_REASON =
  'The tool holds no durable state, so there is no lifecycle to model here.';

function lanesWith(entry: Record<string, unknown>): Record<string, unknown> {
  const base: Record<string, unknown> = {};
  for (const lane of ASSURANCE_LANES) base[lane] = { waived: GOOD_REASON };
  return { ...base, ...entry };
}

test('a config that names every lane parses', () => {
  const lanes = parseAssuranceLanes(lanesWith({ fuzz: { evidence: ['test/a.ts'] } }));
  assert.equal(Object.keys(lanes).length, ASSURANCE_LANES.length);
  assert.equal(lanes.fuzz?.kind, 'satisfied');
  assert.equal(lanes.model?.kind, 'waived');
});

test('an unknown lane is rejected instead of ignored', () => {
  assert.throws(() => parseAssuranceLanes({ mutation: { waived: GOOD_REASON }, vibes: { waived: GOOD_REASON } }), ConfigError);
});

test('a waiver needs a real sentence, because it is a claim about risk', () => {
  assert.throws(() => parseAssuranceLanes({ mutation: { waived: 'n/a' } }), /at least 8 words/);
  assert.throws(() => parseAssuranceLanes({ mutation: { waived: '*'.repeat(30) } }), /at least 8 words/);
});

test('a lane cannot be both waived and evidenced', () => {
  assert.throws(
    () => parseAssuranceLanes({ mutation: { waived: GOOD_REASON, evidence: ['test/a.ts'] } }),
    /declares more than one state|waived and also declares evidence/,
  );
});

test('debt is its own state: the risk applies and the work is not done', () => {
  const lanes = parseAssuranceLanes(lanesWith({ mutation: { debt: GOOD_REASON } }));
  assert.equal(lanes.mutation?.kind, 'debt');
  const report = evaluateAssurance('/nowhere', lanes, []);
  assert.deepEqual(report.debt, ['mutation']);
  assert.deepEqual(report.waived.includes('mutation'), false);
  assert.deepEqual(report.violations, []);
});

test('a debt note needs the same real sentence as a waiver', () => {
  assert.throws(() => parseAssuranceLanes({ mutation: { debt: 'later' } }), /at least 8 words/);
});

test('a lane cannot be debt and evidence, or debt and waived', () => {
  assert.throws(
    () => parseAssuranceLanes({ mutation: { debt: GOOD_REASON, evidence: ['a.ts'] } }),
    /declares more than one state/,
  );
  assert.throws(
    () => parseAssuranceLanes({ mutation: { debt: GOOD_REASON, waived: GOOD_REASON } }),
    /declares more than one state|both waived and debt/,
  );
});

test('an unclassified lane is reported with the question it answers', () => {
  const report = evaluateAssurance('/nowhere', parseAssuranceLanes({ fuzz: { waived: GOOD_REASON } }), []);
  assert.equal(report.missing.length, ASSURANCE_LANES.length - 1);
  assert.equal(report.waived.length, 1);
  const mutation = report.violations.find((violation) => violation.message.startsWith('the mutation lane'));
  assert.ok(mutation, 'the mutation lane is the one nobody classified');
  assert.match(mutation.message, /not classified/);
  assert.match(mutation.message, /Would a wrong line make a test fail/);
});

test('satisfied evidence that is gone is reported as stale, not passed', () => {
  const root = createRepo({ 'elsewhere.ts': '' });
  try {
    const report = evaluateAssurance(
      root.replaceAll('\\', '/'),
      { fuzz: { id: 'fuzz', kind: 'satisfied', evidence: ['test/fuzz.test.ts'], adapter: undefined } },
      [],
    );
    const stale = report.violations.filter((violation) => violation.kind === 'stale');
    assert.equal(stale.length, 1);
    assert.match(stale[0]?.message ?? '', /evidence, and that file is gone/);
  } finally {
    removeRepo(root);
  }
});

test('a lane whose evidence is gone is stale, never counted as satisfied', () => {
  const root = createRepo({ 'elsewhere.ts': '' });
  try {
    const report = evaluateAssurance(
      root.replaceAll('\\', '/'),
      {
        fuzz: { id: 'fuzz', kind: 'satisfied', evidence: ['test/fuzz.test.ts'], adapter: undefined },
        mutation: { id: 'mutation', kind: 'satisfied', evidence: ['elsewhere.ts'], adapter: undefined },
      },
      [],
    );
    assert.deepEqual(report.satisfied, ['mutation'], 'the lane whose file exists is the satisfied one');
    assert.deepEqual(report.stale, ['fuzz'], 'the lane whose file is gone is stale, not satisfied');
    assert.equal(report.violations.filter((violation) => violation.kind === 'stale').length, 1);
    assert.equal(report.missing.length, ASSURANCE_LANES.length - 2);
  } finally {
    removeRepo(root);
  }
});

test('a lane naming an adapter that is not configured is stale, because nothing would run', () => {
  const root = createRepo({ 'a.ts': '' });
  try {
    const report = evaluateAssurance(
      root.replaceAll('\\', '/'),
      { mutation: { id: 'mutation', kind: 'satisfied', evidence: ['a.ts'], adapter: 'stryker' } },
      ['eslint'],
    );
    assert.ok(report.violations.some((violation) => /not configured/.test(violation.message)));
  } finally {
    removeRepo(root);
  }
});

test('an adapter that is configured but disabled does not satisfy a lane, because it runs nothing', () => {
  const root = createRepo({ 'test/measured.test.ts': '' });
  try {
    const lanes = parseAssuranceLanes({
      mutation: { evidence: ['test/measured.test.ts'], adapter: 'stryker' },
    });
    const enabled = evaluateAssurance(root.replaceAll('\\', '/'), lanes, configuredAdapterIds([
      { ...STRIKER, enabled: true },
    ]));
    assert.deepEqual(enabled.satisfied, ['mutation']);
    const disabled = evaluateAssurance(root.replaceAll('\\', '/'), lanes, configuredAdapterIds([
      { ...STRIKER, enabled: false },
    ]));
    assert.deepEqual(disabled.stale, ['mutation'], 'a disabled adapter leaves the lane unproven');
    assert.match(disabled.violations[0]?.message ?? '', /not configured/);
  } finally {
    removeRepo(root);
  }
});

test('every lane answered leaves no violation', () => {
  const root = createRepo({ 'test/a.ts': '' });
  try {
    const report = evaluateAssurance(
      root.replaceAll('\\', '/'),
      parseAssuranceLanes(lanesWith({ fuzz: { evidence: ['test/a.ts'] } })),
      [],
    );
    assert.deepEqual(report.violations, []);
    assert.equal(report.waived.length, ASSURANCE_LANES.length - 1);
  } finally {
    removeRepo(root);
  }
});

const DEEP: AdapterSpec = {
  id: 'mutation',
  title: 'mutation score',
  detect: [],
  command: 'node',
  args: ['-e', 'process.exit(0)'],
  parse: 'exit',
  weight: 2,
  blocking: true,
  enabled: true,
  timeoutMs: 60_000,
  tier: 'deep',
};

async function runTier(tier: 'fast' | 'deep'): Promise<RunResult> {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    const raw = validateUserConfig({ adapters: [DEEP], assurance: lanesWith({}) }, '<test>');
    const config = resolveConfig(raw, root.replaceAll('\\', '/'));
    const engine = await runEngine({
      root: config.root,
      config,
      baseline: null,
      gateFilter: null,
      ruleFilter: null,
      noAdapters: false,
      noNative: true,
      strict: false,
      tier,
      log: () => undefined,
    });
    return engine.result;
  } finally {
    removeRepo(root);
  }
}

test('a deep adapter is skipped in a fast run and says so under Not checked', async () => {
  const result = await runTier('fast');
  const gate = result.gates.find((entry) => entry.id === 'mutation');
  assert.equal(gate?.status, 'skip');
  assert.match(gate?.note ?? '', /deep check/);
  assert.ok(result.adaptersSkipped.some((entry) => entry.id === 'mutation'));
});

test('a deep adapter runs when the deep tier is asked for', async () => {
  const result = await runTier('deep');
  const gate = result.gates.find((entry) => entry.id === 'mutation');
  assert.equal(gate?.status, 'pass');
});
