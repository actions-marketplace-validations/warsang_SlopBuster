import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOutput } from '../src/core/parsers.ts';

const rel = (path: string): string => path.replace(/^\/repo\//, '');

const base = {
  adapterId: 'tool',
  minScore: 90,
  rel,
  status: 0,
  stderr: '',
} as const;

test('eslint json errors and warnings become findings', () => {
  const payload = JSON.stringify([
    {
      filePath: '/repo/src/a.ts',
      messages: [
        { ruleId: 'no-console', severity: 2, line: 4, column: 3, message: 'unexpected console' },
        { ruleId: 'eqeqeq', severity: 1, line: 9, column: 1, message: 'use ===' },
      ],
    },
    { filePath: '/repo/src/b.ts', messages: [] },
  ]);
  const parsed = parseOutput({ ...base, mode: 'eslint-json', stdout: payload });
  assert.equal(parsed.findings.length, 2);
  assert.equal(parsed.findings[0]?.file, 'src/a.ts');
  assert.equal(parsed.findings[0]?.line, 4);
  assert.equal(parsed.findings[0]?.severity, 'error');
  assert.equal(parsed.findings[1]?.severity, 'warning');
  assert.equal(parsed.metrics.errors, 1);
  assert.equal(parsed.metrics.warnings, 1);
  assert.equal(parsed.passed, false);
});

test('a clean eslint report passes', () => {
  const parsed = parseOutput({
    ...base,
    mode: 'eslint-json',
    stdout: JSON.stringify([{ filePath: '/repo/src/a.ts', messages: [] }]),
  });
  assert.equal(parsed.findings.length, 0);
  assert.equal(parsed.passed, true);
});

test('eslint output that is not json becomes a tool finding', () => {
  const parsed = parseOutput({ ...base, mode: 'eslint-json', stdout: 'not json', status: 2 });
  assert.equal(parsed.findings.length, 1);
  assert.equal(parsed.passed, false);
});

test('sarif results carry file, line and level', () => {
  const payload = JSON.stringify({
    runs: [
      {
        results: [
          {
            ruleId: 'py/sql-injection',
            level: 'error',
            message: { text: 'possible injection' },
            locations: [
              { physicalLocation: { artifactLocation: { uri: 'file:///repo/db.py' }, region: { startLine: 12 } } },
            ],
          },
        ],
      },
    ],
  });
  const parsed = parseOutput({ ...base, mode: 'sarif', stdout: payload });
  assert.equal(parsed.findings.length, 1);
  assert.equal(parsed.findings[0]?.file, 'db.py');
  assert.equal(parsed.findings[0]?.line, 12);
  assert.equal(parsed.findings[0]?.severity, 'error');
  assert.equal(parsed.passed, false);
});

test('the default stream pattern reads file line and message', () => {
  const parsed = parseOutput({
    ...base,
    mode: 'stream',
    stdout: 'src/a.ts:7:3 error  Unexpected token\n',
    status: 1,
  });
  assert.equal(parsed.findings.length, 1);
  assert.equal(parsed.findings[0]?.file, 'src/a.ts');
  assert.equal(parsed.findings[0]?.line, 7);
  assert.equal(parsed.findings[0]?.column, 3);
  assert.equal(parsed.passed, false);
});

test('a custom stream pattern with named groups is honoured', () => {
  const parsed = parseOutput({
    ...base,
    mode: 'stream',
    pattern: '^(?<file>[^\\s]+) line (?<line>\\d+) (?<message>.+)$',
    stdout: 'a/b.ts line 3 unused import\n',
    status: 1,
  });
  assert.equal(parsed.findings.length, 1);
  assert.equal(parsed.findings[0]?.file, 'a/b.ts');
  assert.equal(parsed.findings[0]?.line, 3);
});

test('an invalid stream pattern is reported instead of crashing', () => {
  const parsed = parseOutput({ ...base, mode: 'stream', pattern: '([', stdout: 'x', status: 1 });
  assert.equal(parsed.findings.length, 1);
  assert.equal(parsed.passed, false);
});

test('an exit adapter passes on zero and reports stderr otherwise', () => {
  assert.equal(parseOutput({ ...base, mode: 'exit', stdout: '', status: 0 }).passed, true);
  const failed = parseOutput({ ...base, mode: 'exit', stdout: '', stderr: 'boom', status: 3 });
  assert.equal(failed.passed, false);
  assert.equal(failed.findings[0]?.message, 'boom');
});

test('a desloppify score above the floor passes', () => {
  const parsed = parseOutput({
    ...base,
    mode: 'desloppify',
    stdout: JSON.stringify({ objective_score: 93.4, scan_count: 2 }),
  });
  assert.equal(parsed.passed, true);
  assert.equal(parsed.metrics.objectiveScore, 93.4);
});

test('a desloppify score below the floor fails and names the floor', () => {
  const parsed = parseOutput({
    ...base,
    mode: 'desloppify',
    stdout: JSON.stringify({ objective_score: 71.2, scan_count: 1 }),
  });
  assert.equal(parsed.passed, false);
  assert.match(parsed.findings[0]?.message ?? '', /below the 90 floor/);
});

test('a desloppify score with no completed scan is not trusted', () => {
  const parsed = parseOutput({
    ...base,
    mode: 'desloppify',
    stdout: JSON.stringify({ objective_score: 100, scan_count: 0 }),
  });
  assert.equal(parsed.passed, false);
});
