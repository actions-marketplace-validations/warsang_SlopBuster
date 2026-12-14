import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ruleFixtureGaps,
  uncoveredScopeViolations,
} from '../src/core/integrity.ts';
import {
  emptyBaseline,
  exemptionKeyOf,
  staleExemptionViolations,
} from '../src/core/baseline.ts';
import type { Baseline } from '../src/core/types.ts';
import { scan } from './helpers.ts';

function baselineWithExemption(rule: string, file: string, reason: string): Baseline {
  const base = emptyBaseline(90);
  return {
    ...base,
    score: 100,
    exemptions: { [rule]: { [file]: reason } },
  };
}

test('an exemption that still matches a finding is not reported', () => {
  const baseline = baselineWithExemption('SB101', 'src/a.ts', 'a reason');
  const hits = new Set([exemptionKeyOf('SB101', 'src/a.ts')]);
  assert.deepEqual(staleExemptionViolations(baseline, hits), []);
});

test('an exemption that matched nothing is a stale violation carrying its reason', () => {
  const baseline = baselineWithExemption('SB101', 'src/a.ts', 'this reason');
  const violations = staleExemptionViolations(baseline, new Set());
  assert.equal(violations.length, 1);
  assert.equal(violations[0]?.kind, 'stale');
  assert.equal(violations[0]?.severity, 'error');
  assert.match(violations[0]?.message ?? '', /matched no finding/);
  assert.match(violations[0]?.message ?? '', /this reason/);
});

test('no baseline means no staleness checks', () => {
  assert.deepEqual(staleExemptionViolations(null, new Set()), []);
});

test('a scope that matches no file fails, because its floor guards nothing', () => {
  const violations = uncoveredScopeViolations([{ path: 'src/core' }, { path: 'src/rules' }], {
    'src/core': -1,
    'src/rules': 97,
  });
  assert.equal(violations.length, 1);
  assert.equal(violations[0]?.file, 'src/core');
  assert.equal(violations[0]?.kind, 'floor');
  assert.match(violations[0]?.message ?? '', /guards nothing/);
});

test('a rule with no fixture is reported, because nothing proves it can fire', () => {
  const gaps = ruleFixtureGaps(['SB101', 'SB102'], { SB101: { positive: 'x', negative: 'y' } });
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0]?.rule, 'SB102');
  assert.match(gaps[0]?.message ?? '', /no fixture/);
});

test('an empty fixture side is reported rather than counted as covered', () => {
  const gaps = ruleFixtureGaps(['SB101'], { SB101: { positive: 'x', negative: '   ' } });
  assert.equal(gaps.length, 1);
  assert.match(gaps[0]?.message ?? '', /empty negative fixture/);
});

test('a fixture for a rule that no longer exists is reported as stale', () => {
  const gaps = ruleFixtureGaps(['SB101'], {
    SB101: { positive: 'x', negative: 'y' },
    SB999: { positive: 'x', negative: 'y' },
  });
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0]?.rule, 'SB999');
  assert.equal(gaps[0]?.kind, 'stale');
});

test('an exemption that no longer matches fails the whole run end to end', async () => {
  const baseline = baselineWithExemption('SB101', 'src/a.ts', 'a placeholder we removed');
  const result = await scan({ 'src/a.ts': 'export const a = 1;\n' }, { baseline });
  assert.equal(result.verdict, 'fail');
  assert.ok(result.ratchet.some((violation) => violation.kind === 'stale'));
});

test('an exemption that still matches keeps the run clean', async () => {
  const baseline = baselineWithExemption('SB101', 'src/a.ts', 'a placeholder we accept');
  const result = await scan({ 'src/a.ts': '// ... existing code ...\nexport const a = 1;\n' }, { baseline });
  assert.equal(result.verdict, 'pass');
  assert.equal(result.ratchet.length, 0);
});

test('a scoped run does not accuse an exemption of being stale, because it never ran that rule', async () => {
  const baseline = baselineWithExemption('SB106', 'src/a.ts', 'We accept this one.');
  const result = await scan(
    { 'src/a.ts': 'export const a = 1;\n' },
    { baseline, ruleFilter: ['SB101'] },
  );
  assert.equal(
    result.ratchet.some((violation) => violation.kind === 'stale'),
    false,
    'a run that skipped the rule cannot prove the exemption is dead',
  );
});

test('an empty scope fails the run end to end', async () => {
  const result = await scan(
    { 'src/a.ts': 'export const a = 1;\n' },
    { config: { scopes: [{ path: 'src/nowhere', minScore: 90 }] } },
  );
  assert.equal(result.verdict, 'fail');
  assert.ok(result.ratchet.some((violation) => violation.file === 'src/nowhere'));
});
