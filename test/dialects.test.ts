import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverageOf } from '../src/core/coverage.ts';
import { resolveConfig, validateUserConfig } from '../src/core/config.ts';
import { ConfigError } from '../src/core/errors.ts';
import type { SourceFile } from '../src/core/types.ts';
import { ruleCount, scan } from './helpers.ts';

const JAVA_SLOP = '// ... existing code ...\nclass A { int f() { return 1; } }\n';
const RUBY_SLOP = '# ... existing code ...\ndef f; 1; end\n';
const AWS_KEY = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');

test('a tree in a language the rules cannot read fails instead of scoring 100', async () => {
  const result = await scan({ 'src/A.java': JAVA_SLOP });
  const gate = result.gates.find((entry) => entry.id === 'slop');
  assert.equal(gate?.status, 'error');
  assert.equal(gate?.score, 0);
  assert.equal(result.score, 0);
  assert.equal(result.verdict, 'fail');
  assert.equal(result.findings.length, 0);
  assert.match(result.reasons.join(' '), /no source file the built-in rules can read/);
  assert.match(result.reasons.join(' '), /\.java/);
});

test('declaring a dialect makes the comment rules read that language', async () => {
  const result = await scan({ 'src/A.java': JAVA_SLOP }, { config: { dialects: { '.java': 'c-like' } } });
  assert.equal(ruleCount(result, 'SB101'), 1);
  assert.equal(result.gates.find((entry) => entry.id === 'slop')?.status, 'fail');
});

test('the hash dialect reads line comments for languages that use them', async () => {
  const result = await scan({ 'lib/a.rb': RUBY_SLOP }, { config: { dialects: { '.rb': 'hash' } } });
  assert.equal(ruleCount(result, 'SB101'), 1);
});

test('partial coverage is reported as not checked and does not fail the run', async () => {
  const result = await scan({
    'src/a.ts': 'export const a = 1;\n',
    'src/A.java': 'class A { int f() { return 1; } }\n',
  });
  assert.equal(result.verdict, 'pass');
  assert.match(result.unverified[0] ?? '', /skipped 1 file\(s\) in \.java/);
});

test('ignoring the unsupported tree is the documented way out of the guard', async () => {
  const result = await scan(
    { 'src/a.ts': 'export const a = 1;\n', 'legacy/A.java': JAVA_SLOP },
    { config: { ignore: ['legacy/'] } },
  );
  assert.equal(result.verdict, 'pass');
  assert.equal(result.unverified.filter((entry) => entry.includes('dialects')).length, 0);
});

test('a documentation-only tree is not a blind spot', async () => {
  const result = await scan({ 'README.md': '# notes\n' });
  assert.equal(result.verdict, 'pass');
  assert.equal(result.unverified.filter((entry) => entry.includes('dialects')).length, 0);
});

test('the credential rule reads a declared language too', async () => {
  const result = await scan(
    { 'src/A.java': `class A { String k = "${AWS_KEY}"; }\n` },
    { config: { dialects: { '.java': 'c-like' } } },
  );
  assert.equal(ruleCount(result, 'SB603'), 1);
});

test('declaring a dialect also brings those files into scope', () => {
  const config = resolveConfig(validateUserConfig({ dialects: { '.java': 'c-like' } }, '<test>'), '.');
  assert.ok(config.sources.includes('**/*.java'));
});

test('a dialect key without a leading dot is rejected', () => {
  assert.throws(
    () => validateUserConfig({ dialects: { java: 'c-like' } }, '<test>'),
    (error: unknown) => error instanceof ConfigError && /must be a file extension/.test(error.message),
  );
});

test('an unknown dialect is rejected and the message names the allowed ones', () => {
  assert.throws(
    () => validateUserConfig({ dialects: { '.java': 'c' } }, '<test>'),
    (error: unknown) => error instanceof ConfigError && /must be one of c-like, python, hash/.test(error.message),
  );
});

test('coverage counts scannable files apart from unsupported ones', () => {
  const file = (path: string, dialect: SourceFile['dialect'], inScope: boolean): SourceFile => ({
    path,
    abs: `/root/${path}`,
    language: 'other',
    dialect,
    inScope,
    isTest: false,
    isDoc: false,
    isConfig: false,
    lines: 1,
    bytes: 1,
  });
  const coverage = coverageOf([file('a.ts', 'c-like', true), file('B.java', 'none', false), file('c.rb', 'none', false)]);
  assert.equal(coverage.scannable, 1);
  assert.equal(coverage.unscannable, 2);
  assert.deepEqual(coverage.extensions, ['.java', '.rb']);
});
