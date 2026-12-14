import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOutput } from '../src/core/parsers.ts';
import type { ParsedOutput } from '../src/core/parsers.ts';
import { compilePattern, Matcher } from '../src/core/glob.ts';
import { splitLines, scanSource } from '../src/core/lex.ts';
import type { ParseMode } from '../src/core/types.ts';

const MODES: readonly ParseMode[] = [
  'exit',
  'stream',
  'eslint-json',
  'sarif',
  'desloppify',
  'specular-findings',
];

const ALPHABET =
  '{}[]",:;\\/@#$%^&*()_-+=<>?|~`\u0000\u001f\u007f\u00e9\u4e16\uD83D\uDE00 abcdef0123456789';

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function randomText(next: () => number, length: number): string {
  let out = '';
  for (let index = 0; index < length; index += 1) {
    out += ALPHABET[Math.floor(next() * ALPHABET.length)] ?? 'a';
  }
  return out;
}

function nested(depth: number, opener: string, closer: string): string {
  return opener.repeat(depth) + 'x' + closer.repeat(depth);
}

const ADVERSARIAL: readonly string[] = [
  '',
  ' ',
  'null',
  'true',
  '[]',
  '{}',
  '{"findings":null}',
  '{"schema_version":"2","findings":"not an array","workflow_complete":true}',
  '{"runs":[{"results":[{"level":{}}]}]}',
  '[{"filePath":null,"messages":[{"severity":"high","line":"x"}]}]',
  '{"objective_score":"NaN","scan_count":-1}',
  '{"__proto__":{"polluted":true},"findings":[{}]}',
  nested(200, '[', ']'),
  nested(200, '{"a":', '}'),
  '\uD83D\uDE00'.repeat(500),
  'a'.repeat(100_000),
  'file.ts:1:1: ' + 'x'.repeat(10_000),
  ':::::::\n///////\n\\\\\\',
  '\r\n\r\n\t\t\t',
];

function parseWith(mode: ParseMode, stdout: string, pattern?: string, stderr = ''): ParsedOutput {
  return parseOutput({
    adapterId: 'fuzz',
    mode,
    stdout,
    stderr,
    status: 1,
    pattern,
    minScore: 90,
    rel: (path) => path,
  });
}

test('no parser throws on adversarial or random input, and every result is well formed', () => {
  const next = seeded(0x5eed);
  const inputs: string[] = [...ADVERSARIAL];
  for (let index = 0; index < 200; index += 1) {
    inputs.push(randomText(next, Math.floor(next() * 300)));
  }
  for (const mode of MODES) {
    for (const input of inputs) {
      const parsed = parseWith(mode, input, undefined, input);
      assert.equal(typeof parsed.passed, 'boolean', `${mode} returned a non-boolean passed`);
      assert.ok(Array.isArray(parsed.findings), `${mode} returned findings that are not an array`);
      for (const finding of parsed.findings) {
        assert.equal(typeof finding.message, 'string');
        assert.ok(['error', 'warning', 'info'].includes(finding.severity));
      }
    }
  }
});

test('a hostile stream pattern is reported rather than thrown', () => {
  const parsed = parseWith('stream', 'src/a.ts:1:1: boom', '([unclosed');
  assert.equal(parsed.passed, false);
  assert.match(parsed.findings[0]?.message ?? '', /not a valid regular expression/);
});

test('a catastrophic stream pattern is still bounded by the line it reads', () => {
  const parsed = parseWith('stream', 'src/a.ts:1:1: boom', '^(?<file>.*?):(?<line>\\d+):(?<column>\\d+):\\s+(?<message>.+)$');
  assert.equal(parsed.findings.length, 1);
  assert.equal(parsed.findings[0]?.file, 'src/a.ts');
});

test('glob patterns and source scanning survive hostile input', () => {
  for (const pattern of ['**/*.ts', '!(a)', '{a,b}', '[]', '\\', '***', 'a/**/b']) {
    const matcher = new Matcher([pattern]);
    assert.doesNotThrow(() => matcher.matchWithAncestors('src/a.ts'), `${pattern} threw`);
  }
  assert.doesNotThrow(() => compilePattern('['));
  const monster = 'const a = "' + 'x'.repeat(50_000) + '";\n// ' + 'y'.repeat(50_000);
  assert.doesNotThrow(() => scanSource(monster, 'ts'));
  assert.doesNotThrow(() => splitLines(monster));
});
