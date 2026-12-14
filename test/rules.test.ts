import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, ruleCount, scan } from './helpers.ts';

test('SB101 flags a placeholder comment and leaves real prose alone', async () => {
  const result = await scan({
    'src/a.ts': '// ... existing code ...\nexport const a = 1;\n\n// the retry budget is three because the vendor allows one call per second\nexport const b = 2;\n',
  });
  assert.equal(ruleCount(result, 'SB101'), 1);
});

test('SB101 flags the ellipsis placeholder and the elided implementation note', async () => {
  const result = await scan({
    'src/a.ts': '/* ... */\nexport const a = 1;\n// implementation omitted\nexport const b = 2;\n',
  });
  assert.equal(ruleCount(result, 'SB101'), 2);
});

test('SB102 flags a comment that narrates the edit', async () => {
  const result = await scan({
    'src/a.ts': '// now we validate the input\nexport const a = 1;\n',
  });
  assert.equal(ruleCount(result, 'SB102'), 1);
});

test('SB103 flags a decorative banner', async () => {
  const result = await scan({ 'src/a.ts': '// ==================\nexport const a = 1;\n' });
  assert.equal(ruleCount(result, 'SB103'), 1);
});

test('SB104 flags a bare todo and accepts a deferral with a trigger and an owner', async () => {
  const bare = await scan({ 'src/a.ts': '// TODO: tidy this\nexport const a = 1;\n' });
  assert.equal(ruleCount(bare, 'SB104'), 1);
  const good = await scan({
    'src/a.ts': '// TODO(alice): replace when the v2 endpoint ships, blocked by #412\nexport const a = 1;\n',
  });
  assert.equal(ruleCount(good, 'SB104'), 0);
});

test('SB104 flags a shortcut marker that names no upgrade trigger', async () => {
  const result = await scan({
    'src/a.ts': '// shortcut: linear scan\nexport const a = 1;\n// shortcut: linear scan, add an index past ten thousand rows\nexport const b = 2;\n',
  });
  assert.equal(ruleCount(result, 'SB104'), 1);
});

test('SB105 flags an emoji in a code comment but not in markdown', async () => {
  const code = await scan({ 'src/a.ts': '// done \u2705\nexport const a = 1;\n' });
  assert.equal(ruleCount(code, 'SB105'), 1);
  const docs = await scan({ 'README.md': '# Done \u2705\n' });
  assert.equal(ruleCount(docs, 'SB105'), 0);
});

test('SB106 flags transcript text in a source string', async () => {
  const result = await scan({ 'src/a.ts': fixture('ai-attribution.ts') });
  assert.equal(ruleCount(result, 'SB106'), 1);
});

test('SB201 flags an empty catch and a swallowed rejection', async () => {
  const result = await scan({
    'src/a.ts': 'try { go(); } catch {}\nload().catch(() => {});\n',
  });
  assert.equal(ruleCount(result, 'SB201'), 2);
});

test('SB201 leaves a catch that rethrows alone', async () => {
  const result = await scan({
    'src/a.ts': 'try {\n  go();\n} catch (error) {\n  throw new Error("go failed", { cause: error });\n}\n',
  });
  assert.equal(ruleCount(result, 'SB201'), 0);
});

test('SB201 flags an except block that only passes', async () => {
  const result = await scan({ 'src/a.py': 'try:\n    go()\nexcept Exception:\n    pass\n' });
  assert.equal(ruleCount(result, 'SB201'), 1);
});

test('SB202 flags a wrapper that only forwards its arguments', async () => {
  const result = await scan({
    'src/a.ts': 'function outer(a, b) {\n  return inner(a, b);\n}\nfunction real(a, b) {\n  return inner(a, b + 1);\n}\n',
  });
  assert.equal(ruleCount(result, 'SB202'), 1);
});

test('SB203 flags a dependency that is never imported', async () => {
  const result = await scan({
    'package.json': JSON.stringify({ name: 'x', dependencies: { used: '1.0.0', spare: '1.0.0' } }),
    'src/a.ts': "import used from 'used';\nexport const a = used;\n",
  });
  assert.equal(ruleCount(result, 'SB203'), 1);
});

test('SB301 flags every inline suppression form', async () => {
  const result = await scan({
    'src/a.ts': '// eslint-disable-next-line no-console\nexport const a = 1;\n// @ts-ignore\nexport const b = 2;\n',
    'src/b.py': 'x = 1  # type: ignore\n',
  });
  assert.equal(ruleCount(result, 'SB301'), 3);
});

test('SB302 flags a focused test and a skipped test', async () => {
  const result = await scan({
    'test/a.test.ts': "import { test } from 'node:test';\ntest.only('a', () => {});\ntest.skip('b', () => {});\n",
  });
  assert.equal(ruleCount(result, 'SB302'), 2);
});

test('SB303 flags a test case with no assertion and accepts one with an assertion', async () => {
  const result = await scan({
    'test/a.test.ts':
      "import { test } from 'node:test';\ntest('a', () => {\n  run();\n});\ntest('b', () => {\n  expect(run()).toBe(2);\n});\n",
  });
  assert.equal(ruleCount(result, 'SB303'), 1);
});

test('SB304 flags an assertion that compares a value to itself', async () => {
  const result = await scan({ 'test/a.test.ts': fixture('trivial-assertion.ts') });
  assert.equal(ruleCount(result, 'SB304'), 1);
});

test('SB305 flags a scope with source files and no test at all', async () => {
  const result = await scan({
    'src/a.ts': 'export const a = 1;\n',
    'src/b.ts': 'export const b = 2;\n',
    'src/c.ts': 'export const c = 3;\n',
  });
  assert.equal(ruleCount(result, 'SB305'), 1);
});

test('SB305 stays silent once the ratio is met', async () => {
  const result = await scan({
    'src/a.ts': 'export const a = 1;\n',
    'src/b.ts': 'export const b = 2;\n',
    'src/c.ts': 'export const c = 3;\n',
    'test/a.test.ts': "import { test } from 'node:test';\ntest('a', () => {\n  expect(1).toBeGreaterThan(0);\n});\n",
  });
  assert.equal(ruleCount(result, 'SB305'), 0);
});

test('SB401 flags an identical run of lines in two files', async () => {
  const block = [
    'export function heavy(input) {',
    '  const first = input.map(parse);',
    '  const second = first.filter(isValid);',
    '  const third = second.sort(byScore);',
    '  const fourth = third.slice(0, limit);',
    '  return fourth.map(render);',
    '}',
  ].join('\n');
  const result = await scan({ 'src/a.ts': block, 'src/b.ts': `${block}\n` });
  assert.ok(ruleCount(result, 'SB401') >= 1);
});

test('SB501 flags an oversized file', async () => {
  const lines = Array.from({ length: 620 }, (_, index) => `export const value${index} = ${index};`);
  const result = await scan({ 'src/big.ts': `${lines.join('\n')}\n` }, { config: { rules: { SB305: { enabled: false } } } });
  assert.equal(ruleCount(result, 'SB501'), 1);
});

test('SB502 flags a long function body', async () => {
  const body = Array.from({ length: 90 }, (_, index) => `  const v${index} = ${index};`).join('\n');
  const result = await scan({
    'src/a.ts': `export function big() {\n${body}\n  return v0;\n}\n`,
  }, { config: { rules: { SB305: { enabled: false } } } });
  assert.equal(ruleCount(result, 'SB502'), 1);
});

test('SB503 flags control flow nested past the limit', async () => {
  const nested = [
    'export function deep(values) {',
    '  for (const a of values) {',
    '    if (a) {',
    '      for (const b of values) {',
    '        if (b) {',
    '          while (b) {',
    '            if (a) {',
    '              for (const c of values) {',
    '                if (c) {',
    '                  run(a, b, c);',
    '                  stop(a, b, c);',
    '                  done(a, b, c);',
    '                }',
    '              }',
    '            }',
    '          }',
    '        }',
    '      }',
    '    }',
    '  }',
    '}',
  ].join('\n');
  const result = await scan({ 'src/a.ts': `${nested}\n` }, { config: { rules: { SB305: { enabled: false } } } });
  assert.equal(ruleCount(result, 'SB503'), 1);
});

test('SB503 does not call a nested object literal deep control flow', async () => {
  const literal = [
    'export const table = {',
    '  first: {',
    '    second: {',
    '      third: {',
    '        fourth: {',
    '          fifth: {',
    '            sixth: 1,',
    '            seventh: 2,',
    '            eighth: 3,',
    '          },',
    '        },',
    '      },',
    '    },',
    '  },',
    '};',
  ].join('\n');
  const result = await scan({ 'src/a.ts': `${literal}\n` }, { config: { rules: { SB305: { enabled: false } } } });
  assert.equal(ruleCount(result, 'SB503'), 0);
});

test('SB601 flags an editor artifact', async () => {
  const result = await scan({ 'src/a.ts.orig': 'const a = 1;\n', 'src/b.ts': 'export const b = 2;\n' });
  assert.equal(ruleCount(result, 'SB601'), 1);
});

test('SB602 flags a missing final newline and trailing whitespace', async () => {
  const result = await scan({ 'src/a.ts': 'export const a = 1;   \nexport const b = 2;' });
  assert.ok(ruleCount(result, 'SB602') >= 2);
});

test('SB603 flags an AWS key shape', async () => {
  const result = await scan({ 'src/a.ts': fixture('aws-key.ts') });
  assert.equal(ruleCount(result, 'SB603'), 1);
});

test('SB604 flags a hardcoded password but not a placeholder', async () => {
  const real = await scan({ 'src/a.ts': 'export const password = "hunter2hunter2";\n' });
  assert.equal(ruleCount(real, 'SB604'), 1);
  const placeholder = await scan({ 'src/a.ts': 'export const password = "changeme-please";\n' });
  assert.equal(ruleCount(placeholder, 'SB604'), 0);
});

test('SB701 flags a copy that drifted from the owner', async () => {
  const result = await scan(
    {
      'src/owner.ts': 'export const LIMIT = 42;\n',
      'src/copy.ts': 'export const LIMIT = 41;\n',
    },
    {
      config: {
        rules: { SB305: { enabled: false } },
        invariants: [
          { id: 'limit', owner: 'src/owner.ts', copies: ['src/copy.ts'], pattern: 'LIMIT\\s*=\\s*\\d+' },
        ],
      },
    },
  );
  assert.equal(ruleCount(result, 'SB701'), 1);
});

test('SB701 stays silent when the copies agree with the owner', async () => {
  const result = await scan(
    {
      'src/owner.ts': 'export const LIMIT = 42;\n',
      'src/copy.ts': 'export const LIMIT = 42;\n',
    },
    {
      config: {
        rules: { SB305: { enabled: false } },
        invariants: [
          { id: 'limit', owner: 'src/owner.ts', copies: ['src/copy.ts'], pattern: 'LIMIT\\s*=\\s*\\d+' },
        ],
      },
    },
  );
  assert.equal(ruleCount(result, 'SB701'), 0);
});

test('clean code produces no error finding at all', async () => {
  const result = await scan({
    'src/a.ts': 'export function add(left: number, right: number): number {\n  return left + right;\n}\n',
    'test/a.test.ts':
      "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add } from '../src/a.ts';\ntest('add', () => {\n  assert.equal(add(1, 2), 3);\n});\n",
    'README.md': '# A tiny module\n\nAdds two numbers.\n',
  });
  const errors = result.findings.filter((finding) => finding.severity === 'error');
  assert.deepEqual(
    errors.map((finding) => finding.rule),
    [],
  );
});
