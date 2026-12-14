import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ruleFixtureGaps } from '../src/core/integrity.ts';
import type { RuleFixture } from '../src/core/integrity.ts';
import { allRules } from '../src/core/registry.ts';
import type { RunResult, UserConfig } from '../src/core/types.ts';
import { ruleCount, scan } from './helpers.ts';
import type { ScanOptions } from './helpers.ts';
import '../src/rules/index.ts';

type FixtureFiles = Readonly<Record<string, string>>;

type FixtureSide = 'positive' | 'negative';

interface RuleFixtureCase {
  readonly ruleId: string;
  readonly config: UserConfig | undefined;
  readonly positive: FixtureFiles | undefined;
  readonly negative: FixtureFiles | undefined;
  readonly skip: string | undefined;
}

const FIXTURE_PATH = new URL('../testdata/rule-fixtures.json', import.meta.url);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function filesOf(ruleId: string, side: FixtureSide, value: unknown): FixtureFiles | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') {
    if (value.trim() === '') throw new Error(`${ruleId} ${side} is an empty string`);
    return { 'src/a.ts': value };
  }
  if (!isRecord(value)) {
    throw new Error(`${ruleId} ${side} must be a string or an object of path -> contents`);
  }
  const files: Record<string, string> = {};
  for (const [path, contents] of Object.entries(value)) {
    if (typeof contents !== 'string') throw new Error(`${ruleId} ${side} file ${path} must hold a string`);
    if (contents.trim() === '') throw new Error(`${ruleId} ${side} file ${path} is empty`);
    files[path] = contents;
  }
  if (Object.keys(files).length === 0) throw new Error(`${ruleId} ${side} names no file`);
  return files;
}

function configOf(ruleId: string, value: unknown): UserConfig | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error(`${ruleId} config must be an object`);
  return value as unknown as UserConfig;
}

function skipOf(ruleId: string, value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error(`${ruleId} skip must be a sentence`);
  return value;
}

function readDocument(): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
  if (!isRecord(parsed)) throw new Error('testdata/rule-fixtures.json must contain a JSON object');
  return parsed;
}

function readCases(document: Readonly<Record<string, unknown>>): readonly RuleFixtureCase[] {
  const cases: RuleFixtureCase[] = [];
  for (const [ruleId, raw] of Object.entries(document)) {
    if (ruleId.startsWith('_')) continue;
    if (!isRecord(raw)) throw new Error(`testdata/rule-fixtures.json: ${ruleId} must be an object`);
    cases.push({
      ruleId,
      config: configOf(ruleId, raw.config),
      positive: filesOf(ruleId, 'positive', raw.positive),
      negative: filesOf(ruleId, 'negative', raw.negative),
      skip: skipOf(ruleId, raw.skip),
    });
  }
  return cases;
}

const DOCUMENT = readDocument();
const CASES = readCases(DOCUMENT);

function wordsIn(sentence: string): number {
  return sentence.trim().split(/\s+/).length;
}

function flatten(files: FixtureFiles | undefined): string {
  return files === undefined ? '' : Object.values(files).join('\n');
}

function describeFindings(result: RunResult): string {
  if (result.findings.length === 0) return 'no findings';
  return result.findings
    .map((finding) => `${finding.file ?? '?'}:${finding.line ?? 0} ${finding.message}`)
    .join(' | ');
}

function scanOptionsFor(entry: RuleFixtureCase): ScanOptions {
  const base: ScanOptions = { ruleFilter: [entry.ruleId] };
  return entry.config === undefined ? base : { ...base, config: entry.config };
}

function assertGateRan(result: RunResult, ruleId: string, side: FixtureSide): void {
  const gate = result.gates.find((entry) => entry.id === 'slop');
  assert.ok(
    gate !== undefined,
    `${ruleId} ${side} fixture: the slop gate did not run (${describeFindings(result)}), so a count of zero would prove nothing`,
  );
  assert.notEqual(
    gate.status,
    'error',
    `${ruleId} ${side} fixture crashed the gate, which hides every finding behind one 'slop' error: ${describeFindings(result)}`,
  );
}

test('every registered rule declares a positive and a negative fixture', (context) => {
  const readme = DOCUMENT._readme;
  assert.ok(
    Array.isArray(readme) &&
      readme.length > 0 &&
      readme.every((line) => typeof line === 'string' && line.trim() !== ''),
    'testdata/rule-fixtures.json needs a _readme array of strings that documents the fixture shapes',
  );

  const ruleIds = allRules().map((rule) => rule.id);
  const fixtures: Record<string, RuleFixture> = {};
  const skipped: string[] = [];
  for (const entry of CASES) {
    const reason = entry.skip;
    if (reason !== undefined) {
      skipped.push(entry.ruleId);
      assert.equal(entry.positive, undefined, `${entry.ruleId} has a skip and a positive fixture; keep one`);
      assert.equal(entry.negative, undefined, `${entry.ruleId} has a skip and a negative fixture; keep one`);
      assert.ok(
        wordsIn(reason) >= 8 && reason.trim().endsWith('.'),
        `${entry.ruleId} skip must be a sentence that says why the rule cannot fire here, got: ${reason}`,
      );
      context.diagnostic(`${entry.ruleId} is skipped: ${reason}`);
      continue;
    }
    fixtures[entry.ruleId] = {
      positive: flatten(entry.positive),
      negative: flatten(entry.negative),
    };
  }

  const floor = DOCUMENT._floor;
  assert.equal(typeof floor, 'number', 'testdata/rule-fixtures.json needs a _floor: the count may not fall');
  assert.ok(
    ruleIds.length >= (floor as number),
    `the rule inventory fell to ${ruleIds.length}, below its floor of ${String(floor)}. Removing a rule and its fixture must fail here, or a rule can vanish in a diff nobody reads.`,
  );

  const unregistered = CASES.map((entry) => entry.ruleId).filter((id) => !ruleIds.includes(id));
  assert.deepEqual(
    unregistered,
    [],
    `testdata/rule-fixtures.json names rules that are not registered: ${unregistered.join(', ')}`,
  );

  const gaps = ruleFixtureGaps(
    ruleIds.filter((id) => !skipped.includes(id)),
    fixtures,
  );
  assert.deepEqual(
    gaps.map((gap) => `${gap.severity} ${gap.rule}: ${gap.message}`),
    [],
  );
});

for (const entry of CASES) {
  const positive = entry.positive;
  const negative = entry.negative;
  if (positive === undefined && negative === undefined) continue;
  test(`${entry.ruleId} catches its positive fixture and leaves its negative fixture alone`, async () => {
    if (positive !== undefined) {
      const caught = await scan(positive, scanOptionsFor(entry));
      assertGateRan(caught, entry.ruleId, 'positive');
      const hits = ruleCount(caught, entry.ruleId);
      assert.ok(
        hits > 0,
        `${entry.ruleId} positive fixture produced no ${entry.ruleId} finding, so the rule no longer catches the shape it exists for: ${describeFindings(caught)}`,
      );
    }

    if (negative !== undefined) {
      const cleared = await scan(negative, scanOptionsFor(entry));
      assertGateRan(cleared, entry.ruleId, 'negative');
      const noise = ruleCount(cleared, entry.ruleId);
      assert.equal(
        noise,
        0,
        `${entry.ruleId} negative fixture is reported ${noise} time(s) although it must pass: ${describeFindings(cleared)}`,
      );
    }
  });
}
