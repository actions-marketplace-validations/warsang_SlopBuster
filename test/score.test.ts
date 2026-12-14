import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveBudget, ruleScore, toPercent, verdictOf, weightedMean } from '../src/core/score.ts';

test('a zero tolerance rule scores one only when it has no finding', () => {
  assert.equal(ruleScore('zero-tolerance', 0, 10), 1);
  assert.equal(ruleScore('zero-tolerance', 1, 10), 0);
  assert.equal(ruleScore('zero-tolerance', 50, 10), 0);
});

test('a budgeted rule decays linearly to zero at the budget', () => {
  assert.equal(ruleScore('budgeted', 0, 10), 1);
  assert.equal(ruleScore('budgeted', 5, 10), 0.5);
  assert.equal(ruleScore('budgeted', 10, 10), 0);
  assert.equal(ruleScore('budgeted', 20, 10), 0);
});

test('a budgeted rule with a zero budget behaves like zero tolerance', () => {
  assert.equal(ruleScore('budgeted', 0, 0), 1);
  assert.equal(ruleScore('budgeted', 1, 0), 0);
});

test('an advisory rule never costs more than a quarter of its weight', () => {
  assert.equal(ruleScore('advisory', 0, 1), 1);
  assert.equal(ruleScore('advisory', 1, 1), 0.9375);
  assert.equal(ruleScore('advisory', 4, 1), 0.75);
  assert.equal(ruleScore('advisory', 400, 1), 0.75);
});

test('an absolute budget does not move with the source size', () => {
  assert.equal(effectiveBudget(10, 'absolute', 100), 10);
  assert.equal(effectiveBudget(10, 'absolute', 100_000), 10);
});

test('a per thousand line budget scales with the source size', () => {
  assert.equal(effectiveBudget(6, 'per-kloc', 1000), 6);
  assert.equal(effectiveBudget(6, 'per-kloc', 5000), 30);
  assert.equal(effectiveBudget(6, 'per-kloc', 0), 3);
});

test('a weighted mean ignores zero weight items', () => {
  const mean = weightedMean([
    { score: 1, weight: 3 },
    { score: 0, weight: 0 },
    { score: 0.5, weight: 1 },
  ]);
  assert.equal(mean, 0.875);
});

test('a weighted mean of nothing is a perfect score', () => {
  assert.equal(weightedMean([]), 1);
});

test('a percentage keeps one decimal place', () => {
  assert.equal(toPercent(0.8765), 87.7);
  assert.equal(toPercent(-1), 0);
  assert.equal(toPercent(2), 100);
});

test('the verdict fails on a score below the floor even with no blocking finding', () => {
  assert.equal(verdictOf({ score: 80, minScore: 90, failing: false, warned: false }), 'fail');
});

test('the verdict warns when the only problem is a warning', () => {
  assert.equal(verdictOf({ score: 95, minScore: 90, failing: false, warned: true }), 'warn');
});

test('the verdict passes when nothing fails and nothing warns', () => {
  assert.equal(verdictOf({ score: 95, minScore: 90, failing: false, warned: false }), 'pass');
});
