import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBaseline,
  countByRuleAndFile,
  emptyBaseline,
  evaluateRatchet,
  pruneBaseline,
  serializeBaseline,
  isExempt,
  NO_FILE,
} from '../src/core/baseline.ts';
import { partitionFindings } from '../src/core/partition.ts';
import { resolveConfig, validateUserConfig } from '../src/core/config.ts';
import type { Baseline, Finding, RunResult } from '../src/core/types.ts';
import { scan } from './helpers.ts';

function findingOf(rule: string, file: string | undefined, severity: Finding['severity'] = 'error'): Finding {
  return { rule, severity, message: 'm', hint: 'h', file };
}

function resultWith(findings: readonly Finding[], score = 95): RunResult {
  return {
    configVersion: 1,
    root: '/repo',
    verdict: 'pass',
    score,
    minScore: 90,
    baselineScore: null,
    tolerance: 0.15,
    gates: [],
    findings,
    ratchet: [],
    reasons: [],
    fileCount: 1,
    durationMs: 0,
    adaptersSkipped: [],
    unverified: [],
  };
}

function baselineOf(ledger: Baseline['ledger'], score = 95, exemptions: Baseline['exemptions'] = {}): Baseline {
  return { ...emptyBaseline(90), ledger, score, exemptions };
}

function config(): ReturnType<typeof resolveConfig> {
  return resolveConfig(validateUserConfig({ adapters: [] }, '<t>'), '/repo');
}

test('a finding with no ledger entry is a new violation', () => {
  const violations = evaluateRatchet(
    resultWith([findingOf('SB301', 'src/a.ts')]),
    baselineOf({}),
    config(),
  );
  assert.equal(violations.filter((violation) => violation.kind === 'new').length, 1);
});

test('a finding inside its recorded count is accepted', () => {
  const violations = evaluateRatchet(
    resultWith([findingOf('SB301', 'src/a.ts')]),
    baselineOf({ SB301: { 'src/a.ts': { count: 1 } } }),
    config(),
  );
  assert.deepEqual(violations, []);
});

test('a finding above its recorded count is a grown violation', () => {
  const violations = evaluateRatchet(
    resultWith([findingOf('SB301', 'src/a.ts'), findingOf('SB301', 'src/a.ts')]),
    baselineOf({ SB301: { 'src/a.ts': { count: 1 } } }),
    config(),
  );
  assert.equal(violations.filter((violation) => violation.kind === 'grown').length, 1);
});

test('a ledger entry with no matching finding is stale', () => {
  const violations = evaluateRatchet(resultWith([]), baselineOf({ SB301: { 'src/a.ts': { count: 2 } } }), config());
  assert.equal(violations.filter((violation) => violation.kind === 'stale').length, 1);
});

test('an exemption removes the finding from the count and from scoring', () => {
  const baseline = baselineOf({}, 95, { SB301: { 'src/a.ts': 'generated file, the tool owns it' } });
  const finding = findingOf('SB301', 'src/a.ts');
  assert.equal(isExempt(finding, baseline), true);
  assert.deepEqual(evaluateRatchet(resultWith([finding]), baseline, config()), []);
  assert.equal(partitionFindings([finding], baseline).fresh.length, 0);
});

test('info findings are never enforced by the ledger', () => {
  const violations = evaluateRatchet(
    resultWith([findingOf('SB502', 'src/a.ts', 'info')]),
    baselineOf({}),
    config(),
  );
  assert.deepEqual(violations, []);
});

test('a score below the recorded score is a violation', () => {
  const violations = evaluateRatchet(resultWith([], 90), baselineOf({}, 96), config());
  assert.equal(violations.filter((violation) => violation.kind === 'score').length, 1);
});

test('a score inside the tolerance is not a regression', () => {
  const violations = evaluateRatchet(resultWith([], 95.9), baselineOf({}, 96), config());
  assert.deepEqual(violations, []);
});

test('a score below the floor fails even when the ledger matches', () => {
  const violations = evaluateRatchet(resultWith([], 80), baselineOf({}, 0), config());
  assert.equal(violations.filter((violation) => violation.kind === 'floor').length, 1);
});

test('the stricter of the config floor and the recorded floor wins', () => {
  const strict = resolveConfig(validateUserConfig({ adapters: [], minScore: 97 }, '<t>'), '/repo');
  const violations = evaluateRatchet(resultWith([], 95), baselineOf({}, 90), strict);
  assert.equal(violations.filter((violation) => violation.kind === 'floor').length, 1);
});

test('a finding with no file is keyed to the scope', () => {
  const counts = countByRuleAndFile([findingOf('SB305', undefined)]);
  assert.equal(counts.get('SB305')?.get(NO_FILE), 1);
});

test('building a baseline records the current score and counts', () => {
  const result = resultWith([findingOf('SB301', 'src/a.ts')], 88);
  const built = buildBaseline(result, null, config());
  assert.equal(built.score, 88);
  assert.equal(built.ledger.SB301?.['src/a.ts']?.count, 1);
});

test('rebuilding a baseline keeps a written reason', () => {
  const previous = baselineOf({ SB301: { 'src/a.ts': { count: 1, reason: 'legacy module' } } });
  const built = buildBaseline(resultWith([findingOf('SB301', 'src/a.ts')]), previous, config());
  assert.equal(built.ledger.SB301?.['src/a.ts']?.reason, 'legacy module');
});

test('pruning drops entries that no longer match and reports them', () => {
  const previous = baselineOf({ SB301: { 'src/a.ts': { count: 1 }, 'src/gone.ts': { count: 1 } } });
  const pruned = pruneBaseline(previous, resultWith([findingOf('SB301', 'src/a.ts')]));
  assert.equal(pruned.removed.length, 1);
  assert.equal(pruned.baseline.ledger.SB301?.['src/gone.ts'], undefined);
  assert.equal(pruned.baseline.ledger.SB301?.['src/a.ts']?.count, 1);
});

test('the serialized baseline is valid json with a stable key order', () => {
  const baseline = baselineOf({ SB301: { 'src/b.ts': { count: 1 }, 'src/a.ts': { count: 2 } } });
  const text = serializeBaseline(baseline, config());
  const parsed = JSON.parse(text) as { ledger: Record<string, Record<string, unknown>> };
  assert.deepEqual(Object.keys(parsed.ledger.SB301 ?? {}), ['src/a.ts', 'src/b.ts']);
});

test('a partition splits findings into accepted and fresh by recorded count', () => {
  const baseline = baselineOf({ SB301: { 'src/a.ts': { count: 1 } } });
  const partition = partitionFindings(
    [findingOf('SB301', 'src/a.ts'), findingOf('SB301', 'src/a.ts')],
    baseline,
  );
  assert.equal(partition.accepted.length, 1);
  assert.equal(partition.fresh.length, 1);
});

test('a repository whose findings are all in the ledger passes', async () => {
  const files = { 'src/a.ts': '// eslint-disable-next-line no-console\nexport const a = 1;\n' };
  const first = await scan(files);
  assert.equal(first.verdict, 'fail');
  const baseline = buildBaseline(first, null, config());
  const second = await scan(files, { baseline });
  assert.notEqual(second.verdict, 'fail');
});

test('a repository that gains a finding fails against its baseline', async () => {
  const clean = { 'src/a.ts': 'export const a = 1;\n' };
  const baseline = buildBaseline(await scan(clean), null, config());
  const dirty = await scan(
    { 'src/a.ts': '// eslint-disable-next-line no-console\nexport const a = 1;\n' },
    { baseline },
  );
  assert.equal(dirty.verdict, 'fail');
});
