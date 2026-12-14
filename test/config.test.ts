import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveConfig, validateUserConfig, DEFAULT_SOURCES } from '../src/core/config.ts';
import { presetAdapters } from '../src/core/adapters.ts';

test('an empty config produces documented defaults', () => {
  const config = resolveConfig(validateUserConfig({}, '<t>'), '/repo');
  assert.equal(config.minScore, 90);
  assert.equal(config.tolerance, 0.15);
  assert.equal(config.version, 1);
  assert.deepEqual(config.sources, DEFAULT_SOURCES);
  assert.equal(config.minimumDuplicateBlockLines, 6);
  assert.equal(config.maxDuplicateBlockLines, 40);
});

test('an absent adapter list falls back to the detected presets', () => {
  const config = resolveConfig(validateUserConfig({}, '<t>'), '/repo');
  assert.deepEqual(
    config.adapters.map((adapter) => adapter.id),
    presetAdapters().map((adapter) => adapter.id),
  );
});

test('an explicit empty adapter list means no adapter at all', () => {
  const config = resolveConfig(validateUserConfig({ adapters: [] }, '<t>'), '/repo');
  assert.equal(config.adapters.length, 0);
});

test('an unknown key is rejected with a suggestion', () => {
  assert.throws(
    () => validateUserConfig({ minScor: 80 }, '<t>'),
    /unknown key "minScor" .*did you mean "minScore"/,
  );
});

test('a misspelled nested key is rejected', () => {
  assert.throws(() => validateUserConfig({ rules: { SB301: { enabeld: false } } }, '<t>'), /unknown key "enabeld"/);
});

test('a score outside the range is rejected and names the field', () => {
  assert.throws(() => validateUserConfig({ minScore: 140 }, '<t>'), /minScore must be between 0 and 100/);
  assert.throws(() => validateUserConfig({ minScore: 'high' }, '<t>'), /minScore must be a finite number/);
});

test('a rule severity must be one of the three names', () => {
  assert.throws(() => validateUserConfig({ rules: { SB301: { severity: 'fatal' } } }, '<t>'), /severity must be one of/);
});

test('an unknown parse mode is rejected with the allowed list', () => {
  assert.throws(
    () =>
      validateUserConfig(
        { adapters: [{ id: 'x', command: 'x', parse: 'xml' }] },
        '<t>',
      ),
    /parse must be one of exit, stream, eslint-json, sarif, desloppify/,
  );
});

test('an invariant without a pattern is rejected', () => {
  assert.throws(
    () => validateUserConfig({ invariants: [{ id: 'a', owner: 'src/a.ts', copies: ['src/b.ts'] }] }, '<t>'),
    /pattern/,
  );
});

test('a scope is normalised to a relative path', () => {
  const config = resolveConfig(
    validateUserConfig({ scopes: [{ path: './packages/core/', minScore: 85 }] }, '<t>'),
    '/repo',
  );
  assert.equal(config.scopes[0]?.path, 'packages/core');
  assert.equal(config.scopes[0]?.minScore, 85);
});

test('a gate may be disabled explicitly', () => {
  const config = resolveConfig(validateUserConfig({ gates: { eslint: { enabled: false } } }, '<t>'), '/repo');
  assert.equal(config.gates.eslint?.enabled, false);
});

test('the min score override wins over the file', () => {
  const config = resolveConfig(validateUserConfig({ minScore: 80 }, '<t>'), '/repo', { minScore: 95 });
  assert.equal(config.minScore, 95);
});

test('the root is normalised to forward slashes', () => {
  const config = resolveConfig(validateUserConfig({}, '<t>'), 'C:\\repo\\sub');
  assert.equal(config.root, 'C:/repo/sub');
});

test('the json schema documents every top level key the loader accepts', async () => {
  const { readFileSync } = await import('node:fs');
  const schema = JSON.parse(
    readFileSync(new URL('../schema/slopbuster.config.schema.json', import.meta.url), 'utf8'),
  ) as { properties: Record<string, unknown> };
  const documented = new Set(Object.keys(schema.properties));
  const accepted = [
    'version',
    'minScore',
    'tolerance',
    'sources',
    'tests',
    'docs',
    'ignore',
    'scopes',
    'rules',
    'gates',
    'adapters',
    'invariants',
    'customGates',
    'maxDuplicateBlockLines',
    'minimumDuplicateBlockLines',
    'report',
  ];
  const missing = accepted.filter((key) => !documented.has(key));
  assert.deepEqual(missing, []);
});

test('the schema rejects an unknown key, like the loader does', async () => {
  const { readFileSync } = await import('node:fs');
  const schema = JSON.parse(
    readFileSync(new URL('../schema/slopbuster.config.schema.json', import.meta.url), 'utf8'),
  ) as { additionalProperties: boolean };
  assert.equal(schema.additionalProperties, false);
});
