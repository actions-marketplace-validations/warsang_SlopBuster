import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePullRequest, latestCheck, stateOf } from '../src/core/mergegate.ts';
import type { PullRequestView, StatusCheck } from '../src/core/mergegate.ts';

function check(name: string, conclusion: string): StatusCheck {
  return { name, status: 'COMPLETED', conclusion };
}

function pr(rollup: readonly StatusCheck[], extra: Partial<PullRequestView> = {}): PullRequestView {
  return { number: 7, title: 'a change', state: 'OPEN', mergeable: 'MERGEABLE', statusCheckRollup: rollup, ...extra };
}

test('every required check green passes', () => {
  const result = evaluatePullRequest(pr([check('test', 'SUCCESS'), check('lint', 'SUCCESS')]), ['test', 'lint']);
  assert.equal(result.ok, true);
  assert.deepEqual(result.unreported, []);
});

test('a required check that never reported fails and is named', () => {
  const result = evaluatePullRequest(pr([check('test', 'SUCCESS')]), ['test', 'upstream pins']);
  assert.equal(result.ok, false);
  assert.deepEqual(result.unreported, ['upstream pins']);
  assert.match(result.lines.join('\n'), /FAIL required upstream pins: missing/);
});

test('a red check that is not required does not fail the gate when requirements are declared', () => {
  const result = evaluatePullRequest(pr([check('test', 'SUCCESS'), check('docs', 'FAILURE')]), ['test']);
  assert.equal(result.ok, true);
  const docs = result.checks.find((entry) => entry.name === 'docs');
  assert.equal(docs?.green, false);
  assert.equal(docs?.required, false);
});

test('with no requirements declared every reported check must be green', () => {
  const result = evaluatePullRequest(pr([check('test', 'SUCCESS'), check('docs', 'FAILURE')]), []);
  assert.equal(result.ok, false);
});

test('a payload that is not a pull request fails instead of crashing the gate', () => {
  for (const payload of [null, undefined, true, 5, 'pr', []]) {
    const result = evaluatePullRequest(payload as never, ['test']);
    assert.equal(result.ok, false, `${JSON.stringify(payload)} must not pass`);
  }
});

test('no checks reported at all fails even when nothing is required', () => {
  const result = evaluatePullRequest(pr([]), []);
  assert.equal(result.ok, false);
  assert.match(result.lines.join('\n'), /none reported/);
});

test('a closed pull request fails regardless of its checks', () => {
  const result = evaluatePullRequest(pr([check('test', 'SUCCESS')], { state: 'MERGED' }), ['test']);
  assert.equal(result.ok, false);
  assert.match(result.lines.join('\n'), /must be OPEN/);
});

test('a conflicting pull request fails', () => {
  const result = evaluatePullRequest(pr([check('test', 'SUCCESS')], { mergeable: 'CONFLICTING' }), ['test']);
  assert.equal(result.ok, false);
  assert.match(result.lines.join('\n'), /must be MERGEABLE/);
});

test('a legacy StatusContext reports its state rather than its conclusion', () => {
  assert.equal(stateOf({ __typename: 'StatusContext', state: 'SUCCESS' }), 'SUCCESS');
  assert.equal(stateOf(null), 'missing');
  assert.equal(stateOf({ status: 'IN_PROGRESS' }), 'IN_PROGRESS');
  assert.equal(stateOf({ status: 'COMPLETED', conclusion: 'NEUTRAL' }), 'NEUTRAL');
});

test('the newest run of a repeated check is the one that counts', () => {
  const older: StatusCheck = { name: 'test', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: '2024-01-01T00:00:00Z' };
  const newer: StatusCheck = { name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: '2024-01-02T00:00:00Z' };
  assert.equal(latestCheck([older, newer], 'test')?.conclusion, 'SUCCESS');
  const result = evaluatePullRequest(pr([older, newer]), ['test']);
  assert.equal(result.ok, true);
});

test('a neutral conclusion counts as green so a skipped optional job does not block', () => {
  const result = evaluatePullRequest(pr([check('test', 'NEUTRAL')]), ['test']);
  assert.equal(result.ok, true);
});
