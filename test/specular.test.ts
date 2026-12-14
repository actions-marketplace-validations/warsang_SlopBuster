import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOutput } from '../src/core/parsers.ts';
import type { ParsedOutput } from '../src/core/parsers.ts';
import { detectAdapter } from '../src/gates/adapter.ts';
import { runEngine } from '../src/core/engine.ts';
import { resolveConfig, validateUserConfig } from '../src/core/config.ts';
import type { AdapterSpec, RunResult } from '../src/core/types.ts';
import { createRepo, removeRepo } from './helpers.ts';

const identity = (path: string): string => path;

function parse(stdout: string): ParsedOutput {
  return parseOutput({
    adapterId: 'specular-findings',
    mode: 'specular-findings',
    stdout,
    stderr: '',
    status: 0,
    minScore: 90,
    rel: identity,
  });
}

const COMPLETE: string = JSON.stringify({
  schema_version: '2',
  system: 'demo',
  generated_by: 'validation-workflow',
  workflow_complete: true,
  findings: [],
});

const ONE_HIGH: string = JSON.stringify({
  schema_version: '2',
  workflow_complete: true,
  findings: [
    {
      id: 'MC-1',
      title: 'the queue drains twice on retry',
      source: 'model-checking',
      severity: 'High',
      invariant: 'NoDoubleDrain',
      affected_code: ['src/queue.ts:812', 'src/worker.ts:44'],
      summary: 'a retry re-enqueues without clearing the lease',
    },
  ],
});

const ARTIFACT_ADAPTER: AdapterSpec = {
  id: 'specular-findings',
  title: 'Specular findings',
  detect: ['artifact:spec/findings.json'],
  source: 'artifact',
  artifact: 'spec/findings.json',
  parse: 'specular-findings',
  weight: 2,
  blocking: true,
  enabled: true,
  timeoutMs: 5_000,
};

async function runArtifact(files: Readonly<Record<string, string>>): Promise<RunResult> {
  const root = createRepo(files);
  try {
    const raw = validateUserConfig({ adapters: [ARTIFACT_ADAPTER] }, '<test>');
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
      log: () => undefined,
    });
    return engine.result;
  } finally {
    removeRepo(root);
  }
}

test('a complete artifact with no findings passes', () => {
  const parsed = parse(COMPLETE);
  assert.equal(parsed.passed, true);
  assert.deepEqual(parsed.findings, []);
});

test('a high finding becomes an error and fails, naming the invariant and the location', () => {
  const parsed = parse(ONE_HIGH);
  assert.equal(parsed.passed, false);
  assert.equal(parsed.findings.length, 1);
  const finding = parsed.findings[0];
  assert.equal(finding?.severity, 'error');
  assert.equal(finding?.file, 'src/queue.ts');
  assert.equal(finding?.line, 812);
  assert.match(finding?.message ?? '', /MC-1: the queue drains twice on retry/);
  assert.match(finding?.hint ?? '', /NoDoubleDrain/);
});

test('a medium finding is a warning, not an error, and does not fail the run', () => {
  const payload = JSON.parse(ONE_HIGH) as Record<string, unknown>;
  const findings = payload['findings'] as Record<string, unknown>[];
  findings[0] = { ...findings[0], severity: 'Medium', affected_code: ['src/a.ts'] };
  const parsed = parse(JSON.stringify(payload));
  assert.equal(parsed.findings[0]?.severity, 'warning');
  assert.equal(parsed.passed, true);
});

test('an incomplete workflow scores nothing rather than scoring well', () => {
  const payload = JSON.parse(COMPLETE) as Record<string, unknown>;
  payload['workflow_complete'] = false;
  const parsed = parse(JSON.stringify(payload));
  assert.equal(parsed.passed, false);
  assert.match(parsed.findings[0]?.message ?? '', /did not record itself as complete/);
});

test('a different schema version is reported rather than coerced', () => {
  const payload = JSON.parse(COMPLETE) as Record<string, unknown>;
  payload['schema_version'] = '3';
  const parsed = parse(JSON.stringify(payload));
  assert.equal(parsed.passed, false);
  assert.equal(parsed.findings[0]?.severity, 'warning');
  assert.match(parsed.findings[0]?.message ?? '', /schema_version 3/);
});

test('output that is not JSON fails with a rule bug, not a silent pass', () => {
  const parsed = parse('not json at all');
  assert.equal(parsed.passed, false);
  assert.equal(parsed.findings[0]?.severity, 'error');
});

test('a location without a line number still resolves its file', () => {
  const payload = JSON.parse(ONE_HIGH) as Record<string, unknown>;
  const findings = payload['findings'] as Record<string, unknown>[];
  findings[0] = { ...findings[0], affected_code: ['src/queue.ts'] };
  const parsed = parse(JSON.stringify(payload));
  assert.equal(parsed.findings[0]?.file, 'src/queue.ts');
  assert.equal(parsed.findings[0]?.line, undefined);
});

test('an artifact adapter is detected from the file and not from a binary on PATH', () => {
  const root = createRepo({ 'spec/findings.json': COMPLETE });
  try {
    const present = detectAdapter(root.replaceAll('\\', '/'), [], ARTIFACT_ADAPTER);
    assert.equal(present.detected, true);
  } finally {
    removeRepo(root);
  }
  const empty = createRepo({ 'src/a.ts': '' });
  try {
    const absent = detectAdapter(empty.replaceAll('\\', '/'), [], ARTIFACT_ADAPTER);
    assert.equal(absent.detected, false);
    assert.match(absent.reason, /no artifact at spec\/findings\.json/);
  } finally {
    removeRepo(empty);
  }
});

test('an artifact adapter gate scores the file it reads', async () => {
  const result = await runArtifact({ 'spec/findings.json': COMPLETE, 'src/a.ts': 'export const a = 1;' });
  const gate = result.gates.find((entry) => entry.id === 'specular-findings');
  assert.equal(gate?.status, 'pass');
  assert.equal(result.score, 100);
});

test('an artifact adapter with a real finding fails the run', async () => {
  const result = await runArtifact({ 'spec/findings.json': ONE_HIGH, 'src/a.ts': 'export const a = 1;' });
  const gate = result.gates.find((entry) => entry.id === 'specular-findings');
  assert.equal(gate?.status, 'fail');
  assert.equal(result.verdict, 'fail');
});

test('a missing artifact makes the gate skip, so an absent tool never helps or hurts', async () => {
  const result = await runArtifact({ 'src/a.ts': 'export const a = 1;' });
  const gate = result.gates.find((entry) => entry.id === 'specular-findings');
  assert.equal(gate?.status, 'skip');
  assert.equal(result.verdict, 'pass');
});
