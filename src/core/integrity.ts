import type { RatchetViolation, ScopeConfig } from './types.ts';

export interface RuleFixture {
  readonly positive: string;
  readonly negative: string;
}

export type RuleFixtures = Readonly<Record<string, RuleFixture | undefined>>;

export function uncoveredScopeViolations(
  scopes: readonly ScopeConfig[],
  scores: Readonly<Record<string, number>>,
): readonly RatchetViolation[] {
  const violations: RatchetViolation[] = [];
  for (const scope of scopes) {
    if (scores[scope.path] !== -1) continue;
    violations.push({
      rule: 'scopes',
      file: scope.path,
      severity: 'error',
      kind: 'floor',
      message:
        `the scope ${scope.path} contains no file in scope, so its floor guards nothing. ` +
        'Point it at a real directory or delete it; a floor nobody can fail is decoration.',
    });
  }
  return violations;
}

export function ruleFixtureGaps(
  ruleIds: readonly string[],
  fixtures: RuleFixtures,
): readonly RatchetViolation[] {
  const violations: RatchetViolation[] = [];
  for (const rule of ruleIds) {
    const fixture = fixtures[rule];
    if (fixture === undefined) {
      violations.push({
        rule,
        file: 'testdata/rule-fixtures.json',
        severity: 'error',
        kind: 'new',
        message: `${rule} has no fixture, so nothing proves it can still fire. A rule that matches nothing passes every other check silently.`,
      });
      continue;
    }
    if (fixture.positive.trim() === '') {
      violations.push({
        rule,
        file: 'testdata/rule-fixtures.json',
        severity: 'error',
        kind: 'new',
        message: `${rule} has an empty positive fixture; it must be code the rule catches`,
      });
    }
    if (fixture.negative.trim() === '') {
      violations.push({
        rule,
        file: 'testdata/rule-fixtures.json',
        severity: 'error',
        kind: 'new',
        message: `${rule} has an empty negative fixture; it must be code the rule leaves alone`,
      });
    }
  }
  for (const rule of Object.keys(fixtures)) {
    if (ruleIds.includes(rule)) continue;
    violations.push({
      rule,
      file: 'testdata/rule-fixtures.json',
      severity: 'warning',
      kind: 'stale',
      message: `${rule} has a fixture but is not a registered rule; the fixture outlived the rule`,
    });
  }
  return violations;
}
