import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createRepo, removeRepo, scan } from './helpers.ts';
import { ConfigError } from '../src/core/errors.ts';
import { PIPELINE_CAPABILITIES, evaluatePipeline, parsePipeline } from '../src/core/pipeline.ts';
import type { PipelineExec } from '../src/core/pipeline.ts';
import { runEngine } from '../src/core/engine.ts';
import { resolveConfig, validateUserConfig } from '../src/core/config.ts';

const TS_SOURCE = 'export const a = 1;\n';
const OPENAPI = 'openapi: 3.0.0\n';
const LONG_REASON = 'The domain has no durable state, so there is nothing for this capability to model.';

test('an unknown capability is rejected and the message names the real ones', () => {
  assert.throws(
    () => parsePipeline({ contrakt: { evidence: ['x'] } }),
    (error: unknown) => error instanceof ConfigError && /is not a capability/.test(error.message),
  );
});

test('a capability cannot be both waived and debt', () => {
  assert.throws(
    () => parsePipeline({ contract: { waived: LONG_REASON, debt: LONG_REASON } }),
    (error: unknown) => error instanceof ConfigError && /both waived and debt/.test(error.message),
  );
});

test('a one-word reason is rejected', () => {
  assert.throws(
    () => parsePipeline({ contract: { waived: 'No.' } }),
    (error: unknown) => error instanceof ConfigError && /at least 8 words/.test(error.message),
  );
});

test('evidence must be a non-empty list of paths', () => {
  assert.throws(
    () => parsePipeline({ contract: { evidence: [] } }),
    (error: unknown) => error instanceof ConfigError && /non-empty array/.test(error.message),
  );
});

test('status distinguishes missing, scaffolded, proven and broken', () => {
  const root = createRepo({ 'contract/openapi.yaml': OPENAPI, 'fuzz/property.test.ts': 'x\n' });
  try {
    const config = parsePipeline({
      contract: { evidence: ['contract/openapi.yaml'], check: ['contract-check'] },
      fuzz: { evidence: ['fuzz/property.test.ts'] },
      mutation: { debt: 'Stryker is not installed, and the suite has never been measured against injected faults.' },
      model: { waived: 'There is no protocol here whose interleavings matter more than the tests already run.' },
    });
    const exec: PipelineExec = (command) => ({ ok: command[0] === 'contract-check', output: '' });
    const report = evaluatePipeline(root, config, { runChecks: true, exec });
    const status = (id: string): string => report.rows.find((row) => row.id === id)?.status ?? 'none';
    assert.equal(status('contract'), 'proven');
    assert.equal(status('fuzz'), 'scaffolded');
    assert.equal(status('model'), 'waived');
    assert.equal(status('model'), 'waived');
    assert.equal(status('dst'), 'missing');
  } finally {
    removeRepo(root);
  }
});

test('a failing check is broken, and so is evidence that vanished', () => {
  const root = createRepo({ 'contract/openapi.yaml': OPENAPI });
  try {
    const failing = evaluatePipeline(
      root,
      parsePipeline({ contract: { evidence: ['contract/openapi.yaml'], check: ['contract-check'] } }),
      { runChecks: true, exec: () => ({ ok: false, output: 'no schema found' }) },
    );
    assert.equal(failing.rows.find((row) => row.id === 'contract')?.status, 'broken');
    assert.match(failing.violations[0]?.message ?? '', /contract-check.*failed/);

    rmSync(join(root, 'contract'), { recursive: true, force: true });
    const gone = evaluatePipeline(
      root,
      parsePipeline({ contract: { evidence: ['contract/openapi.yaml'], check: ['contract-check'] } }),
      { runChecks: true, exec: () => ({ ok: true, output: '' }) },
    );
    assert.equal(gone.rows.find((row) => row.id === 'contract')?.status, 'broken');
  } finally {
    removeRepo(root);
  }
});

test('only a required capability produces a violation', () => {
  const root = createRepo({ 'contract/openapi.yaml': OPENAPI });
  try {
    const optional = evaluatePipeline(root, parsePipeline({ fuzz: { evidence: ['contract/openapi.yaml'] } }), {
      runChecks: true,
      exec: () => ({ ok: true, output: '' }),
    });
    assert.equal(optional.violations.length, 0);

    const required = evaluatePipeline(
      root,
      parsePipeline({ required: ['fuzz'], fuzz: { evidence: ['contract/openapi.yaml'] } }),
      { runChecks: true, exec: () => ({ ok: true, output: '' }) },
    );
    assert.equal(required.violations.length, 1);
    assert.match(required.violations[0]?.message ?? '', /only scaffolded/);
  } finally {
    removeRepo(root);
  }
});

test('a required capability with no entry fails the run', async () => {
  const result = await scan({ 'src/a.ts': TS_SOURCE }, { config: { pipeline: { required: ['contract'] } } });
  assert.equal(result.verdict, 'fail');
  assert.match(result.reasons.join(' '), /contract capability is required and not classified/);
});

test('a required capability with a check declared passes the fast run without executing it', async () => {
  const result = await scan(
    { 'src/a.ts': TS_SOURCE, 'contract/openapi.yaml': OPENAPI },
    {
      config: {
        pipeline: {
          required: ['contract'],
          contract: { evidence: ['contract/openapi.yaml'], check: ['node', '--version'] },
        },
      },
    },
  );
  assert.equal(result.verdict, 'pass');
  assert.equal(result.reasons.length, 0);
});

test('the deep tier runs the check and fails when it fails', async () => {
  const root = createRepo({ 'src/a.ts': TS_SOURCE, 'contract/openapi.yaml': OPENAPI });
  try {
    const raw = validateUserConfig(
      {
        adapters: [],
        pipeline: {
          required: ['contract'],
          contract: { evidence: ['contract/openapi.yaml'], check: ['node', '-e', 'process.exit(1)'] },
        },
      },
      '<test>',
    );
    const config = resolveConfig(raw, root.replaceAll('\\', '/'));
    const engine = await runEngine({
      root: config.root,
      config,
      baseline: null,
      gateFilter: ['slop'],
      ruleFilter: null,
      noAdapters: true,
      noNative: true,
      strict: false,
      tier: 'deep',
      log: () => undefined,
    });
    assert.equal(engine.result.verdict, 'fail');
    assert.match(engine.result.reasons.join(' '), /declares the check/);
  } finally {
    removeRepo(root);
  }
});

test('the json schema names exactly the capabilities the loader accepts, and nothing else', () => {
  const schema = JSON.parse(
    readFileSync(new URL('../schema/slopbuster.config.schema.json', import.meta.url), 'utf8'),
  ) as {
    properties: {
      pipeline: {
        propertyNames: { enum: readonly string[] };
        properties: { required: { items: { enum: readonly string[] } } };
      };
    };
  };
  const pipeline = schema.properties.pipeline;
  const known = [...PIPELINE_CAPABILITIES].sort();
  const isCapability = (entry: string): boolean => entry !== 'required' && !entry.startsWith('_');
  assert.deepEqual(
    [...pipeline.propertyNames.enum].filter(isCapability).sort(),
    known,
    'the schema accepts a capability name the loader rejects, or the reverse, so an editor and the tool disagree',
  );
  assert.deepEqual(
    [...pipeline.properties.required.items.enum].sort(),
    known,
    'pipeline.required names a different set of capabilities than the loader does',
  );
});

test('a capability added to the code is a capability the docs can declare', () => {
  assert.ok(PIPELINE_CAPABILITIES.includes('webui'), 'the webui capability must be known to the tool');
  const parsed = parsePipeline({ required: ['webui'], webui: { evidence: ['e2e'] } });
  assert.deepEqual(parsed.required, ['webui']);
});
