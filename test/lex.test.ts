import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanSource, splitLines } from '../src/core/lex.ts';

test('a line comment is recorded and masked', () => {
  const scan = scanSource('const a = 1; // hello\nconst b = 2;\n', 'ts');
  assert.equal(scan.comments.length, 1);
  assert.equal(scan.comments[0]?.text, '// hello');
  assert.equal(scan.comments[0]?.line, 1);
  assert.equal(scan.masked.includes('hello'), false);
  assert.equal(scan.masked.includes('const a = 1;'), true);
});

test('a block comment spanning lines keeps the line count', () => {
  const source = 'a();\n/* one\ntwo */\nb();\n';
  const scan = scanSource(source, 'ts');
  assert.equal(scan.comments.length, 1);
  assert.equal(scan.comments[0]?.endLine, 3);
  assert.equal(splitLines(scan.masked).length, splitLines(source).length);
});

test('a comment marker inside a string is not a comment', () => {
  const scan = scanSource('const url = "http://example.com";\n', 'ts');
  assert.equal(scan.comments.length, 0);
  assert.equal(scan.strings.length, 1);
  assert.equal(scan.strings[0]?.text, '"http://example.com"');
});

test('a brace inside a string does not reach the masked text', () => {
  const scan = scanSource('const a = "}{";\nconst b = 1;\n', 'ts');
  assert.equal(scan.masked.includes('}{'), false);
  assert.equal(scan.masked.includes('const b = 1;'), true);
});

test('an escaped quote does not end the string', () => {
  const scan = scanSource('const a = "he said \\"hi\\"";\n', 'ts');
  assert.equal(scan.strings.length, 1);
  assert.equal(scan.strings[0]?.text, '"he said \\"hi\\""');
});

test('a regex literal is not treated as division', () => {
  const scan = scanSource('const re = /ab+c/g;\nconst half = total / 2;\n', 'ts');
  assert.equal(scan.strings.filter((segment) => segment.kind === 'regex').length, 1);
});

test('a hash comment is a comment in Python and in shell', () => {
  const python = scanSource('x = 1  # note\n', 'py');
  assert.equal(python.comments.length, 1);
  assert.equal(python.comments[0]?.text, '# note');
  const shell = scanSource('echo hi # note\n', 'sh');
  assert.equal(shell.comments.length, 1);
});

test('a dollar hash in shell is not a comment', () => {
  const scan = scanSource('echo ${#name}\n', 'sh');
  assert.equal(scan.comments.length, 0);
});

test('a Python docstring is recorded as a docstring', () => {
  const scan = scanSource('def f():\n    """Explain."""\n    pass\n', 'py');
  assert.equal(scan.comments.length, 1);
  assert.equal(scan.comments[0]?.kind, 'docstring');
});

test('a template literal keeps interpolation out of the masked text', () => {
  const scan = scanSource('const s = `a ${b} c`;\n', 'ts');
  assert.equal(scan.strings[0]?.kind, 'template');
  assert.equal(scan.masked.includes('${b}'), false);
});

test('markdown is returned unchanged and is never parsed for comments', () => {
  const scan = scanSource('# Title\n\nText // not a comment\n', 'md');
  assert.equal(scan.comments.length, 0);
  assert.equal(scan.masked, '# Title\n\nText // not a comment\n');
});

test('a shebang line does not stop the scan', () => {
  const scan = scanSource('#!/usr/bin/env node\nconst a = 1; // x\n', 'js');
  assert.equal(scan.comments.length, 1);
  assert.equal(scan.comments[0]?.text, '// x');
});
