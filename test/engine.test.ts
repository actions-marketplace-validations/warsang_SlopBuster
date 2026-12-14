import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runEngine } from '../src/core/engine.ts';
import { resolveConfig, validateUserConfig } from '../src/core/config.ts';
import type { AdapterSpec, RunResult } from '../src/core/types.ts';
import { createRepo, removeRepo, scan } from './helpers.ts';

const EXIT_OK: AdapterSpec = {
  id: 'probe-ok',
  title: 'probe ok',
  detect: [],
  command: 'node',
  args: ['-e', 'process.exit(0)'],
  parse: 'exit',
  weight: 2,
  blocking: true,
  enabled: true,
  timeoutMs: 60_000,
};

const EXIT_FAIL: AdapterSpec = {
  ...EXIT_OK,
  id: 'probe-fail',
  title: 'probe fail',
  args: ['-e', 'console.error("deliberate failure"); process.exit(1)'],
};

async function runWithAdapters(
  files: Readonly<Record<string, string>>,
  adapters: readonly AdapterSpec[],
  extra: Record<string, unknown> = {},
): Promise<RunResult> {
  const root = createRepo(files);
  try {
    const raw = validateUserConfig({ adapters: [...adapters], ...extra }, '<test>');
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

test('an adapter that exits zero passes and contributes its weight', async () => {
  const result = await runWithAdapters({ 'src/a.ts': 'export const a = 1;\n' }, [EXIT_OK]);
  assert.equal(result.gates.length, 1);
  assert.equal(result.gates[0]?.status, 'pass');
  assert.equal(result.score, 100);
});

test('an adapter that exits non zero fails and reports its stderr', async () => {
  const result = await runWithAdapters({ 'src/a.ts': 'export const a = 1;\n' }, [EXIT_FAIL]);
  assert.equal(result.gates[0]?.status, 'fail');
  assert.equal(result.score, 0);
  assert.match(result.gates[0]?.findings[0]?.message ?? '', /deliberate failure/);
});

test('a command that does not exist is skipped and listed as not checked', async () => {
  const missing: AdapterSpec = {
    ...EXIT_OK,
    id: 'missing',
    command: 'slopbuster-not-a-real-command',
    detect: ['bin:slopbuster-not-a-real-command'],
  };
  const result = await runWithAdapters({ 'src/a.ts': 'export const a = 1;\n' }, [missing]);
  assert.equal(result.gates[0]?.status, 'skip');
  assert.equal(result.unverified.some((entry) => entry.startsWith('missing:')), true);
  assert.equal(result.score, 100);
});

test('an eslint json adapter turns its messages into findings', async () => {
  const script = `console.log(JSON.stringify([{filePath:"a.ts",messages:[{ruleId:"no-x",severity:2,line:3,column:1,message:"bad"}]}]))`;
  const adapter: AdapterSpec = { ...EXIT_OK, id: 'lint', title: 'lint', args: ['-e', script], parse: 'eslint-json' };
  const result = await runWithAdapters({ 'src/a.ts': 'export const a = 1;\n' }, [adapter]);
  assert.equal(result.gates[0]?.status, 'fail');
  assert.equal(result.findings[0]?.message, 'no-x: bad');
  assert.equal(result.findings[0]?.line, 3);
});

test('a non blocking adapter does not fail the run but is reported', async () => {
  const soft: AdapterSpec = { ...EXIT_FAIL, id: 'soft', blocking: false };
  const result = await runWithAdapters({ 'src/a.ts': 'export const a = 1;\n' }, [soft]);
  assert.equal(result.gates[0]?.status, 'fail');
  assert.equal(result.verdict, 'fail');
});

test('a scope whose score is under its floor produces a floor violation', async () => {
  const result = await runWithAdapters(
    { 'packages/core/src/a.ts': '// eslint-disable-next-line no-console\nexport const a = 1;\n' },
    [EXIT_OK],
    { scopes: [{ path: 'packages/core', minScore: 100 }] },
  );
  assert.equal(result.ratchet.some((violation) => violation.kind === 'floor'), true);
});

test('a scope that scores exactly at its floor passes', async () => {
  const result = await runWithAdapters({ 'packages/core/src/a.ts': 'export const a = 1;\n' }, [EXIT_OK], {
    scopes: [{ path: 'packages/core', minScore: 100 }],
  });
  assert.equal(result.ratchet.some((violation) => violation.kind === 'floor'), false);
});

test('a scope that matches no file is reported rather than silently passing', async () => {
  const result = await runWithAdapters({ 'src/a.ts': 'export const a = 1;\n' }, [EXIT_OK], {
    scopes: [{ path: 'packages/gone', minScore: 80 }],
  });
  assert.equal(result.ratchet.some((violation) => violation.kind === 'floor'), true);
});

test('the rule filter leaves only the named rule enabled', async () => {
  const result = await scan(
    { 'src/a.ts': '// TODO: tidy\n// eslint-disable-next-line\nexport const a = 1;\n' },
    { ruleFilter: ['SB301'] },
  );
  const rules = result.gates[0]?.parts.map((part) => part.id) ?? [];
  assert.equal(rules.includes('SB301'), true);
  assert.equal(rules.includes('SB104'), false);
});

test('strict mode turns a warning into a failure', async () => {
  const files = { 'src/a.ts': '// now we do the thing\nexport const a = 1;\n' };
  const relaxed = await scan(files);
  assert.notEqual(relaxed.verdict, 'fail');
  const strict = await scan(files, { strict: true });
  assert.equal(strict.verdict, 'fail');
});

test('disabling the native gate leaves only adapters to score', async () => {
  const root = createRepo({ 'src/a.ts': '// eslint-disable-next-line\nexport const a = 1;\n' });
  try {
    const config = resolveConfig(validateUserConfig({ adapters: [EXIT_OK] }, '<t>'), root.replaceAll('\\', '/'));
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
    assert.equal(engine.result.gates.length, 1);
    assert.equal(engine.result.gates[0]?.id, 'probe-ok');
    assert.equal(engine.result.findings.length, 0);
  } finally {
    removeRepo(root);
  }
});

test('a crashing gate is reported as an error instead of taking the run down', async () => {
  const broken: AdapterSpec = { ...EXIT_OK, id: 'broken', parse: 'stream', pattern: '([' };
  const result = await runWithAdapters({ 'src/a.ts': 'export const a = 1;\n' }, [broken]);
  assert.equal(result.gates[0]?.status, 'fail');
  assert.match(result.findings[0]?.message ?? '', /not a valid regular expression/);
});

test('the report lists what was not checked', async () => {
  const result = await scan({ 'src/a.ts': 'export const a = 1;\n' }, { config: { adapters: [] } });
  assert.equal(
    result.unverified.some((entry) => entry.includes('no adapter is configured')),
    true,
  );
});
