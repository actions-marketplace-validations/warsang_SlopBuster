import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anyMatch, compilePattern, Matcher } from '../src/core/glob.ts';

test('a bare pattern matches at any depth', () => {
  assert.equal(anyMatch(['*.test.ts'], 'a.test.ts'), true);
  assert.equal(anyMatch(['*.test.ts'], 'src/deep/a.test.ts'), true);
  assert.equal(anyMatch(['*.test.ts'], 'src/deep/a.ts'), false);
});

test('an anchored pattern only matches from the root', () => {
  assert.equal(anyMatch(['src/a.ts'], 'src/a.ts'), true);
  assert.equal(anyMatch(['src/a.ts'], 'other/src/a.ts'), false);
});

test('a double star crosses directories', () => {
  assert.equal(anyMatch(['src/**/*.ts'], 'src/a.ts'), true);
  assert.equal(anyMatch(['src/**/*.ts'], 'src/x/y/a.ts'), true);
  assert.equal(anyMatch(['src/**/*.ts'], 'lib/a.ts'), false);
});

test('a trailing slash ignores the directory and everything under it', () => {
  assert.equal(anyMatch(['dist/'], 'dist/a.js'), true);
  assert.equal(anyMatch(['dist/'], 'src/dist/a.js'), true);
  assert.equal(anyMatch(['dist/'], 'distribute/a.js'), false);
});

test('brace expansion matches each alternative', () => {
  const pattern = compilePattern('**/*.{ts,tsx}');
  assert.equal(pattern.regex.test('a.ts'), true);
  assert.equal(pattern.regex.test('x/b.tsx'), true);
  assert.equal(pattern.regex.test('x/b.js'), false);
});

test('a character class matches one character', () => {
  assert.equal(anyMatch(['file[0-9].ts'], 'file1.ts'), true);
  assert.equal(anyMatch(['file[0-9].ts'], 'filex.ts'), false);
  assert.equal(anyMatch(['file[!0-9].ts'], 'filex.ts'), true);
});

test('a question mark matches exactly one non slash character', () => {
  assert.equal(anyMatch(['a?.ts'], 'ab.ts'), true);
  assert.equal(anyMatch(['a?.ts'], 'a/b.ts'), false);
});

test('the last matching rule wins, so a negation can re-include a file', () => {
  const matcher = new Matcher(['*.log', '!keep.log']);
  assert.equal(matcher.matchWithAncestors('debug.log'), true);
  assert.equal(matcher.matchWithAncestors('keep.log'), false);
});

test('a negation under an excluded directory does not re-include, as in git', () => {
  const matcher = new Matcher(['node_modules/', '!node_modules/keep/']);
  assert.equal(matcher.matchWithAncestors('node_modules/x/a.js'), true);
  assert.equal(matcher.matchWithAncestors('node_modules/keep/a.js'), true);
});

test('an ignored parent directory ignores its contents', () => {
  const matcher = new Matcher(['build/']);
  assert.equal(matcher.matchWithAncestors('build/deep/file.js'), true);
  assert.equal(matcher.matchPath('build/deep/file.js'), false);
});

test('an empty matcher ignores nothing', () => {
  const matcher = new Matcher([]);
  assert.equal(matcher.isEmpty, true);
  assert.equal(matcher.matchWithAncestors('anything/at/all.ts'), false);
});

test('a regex special character in a pattern is matched literally', () => {
  assert.equal(anyMatch(['a+b.ts'], 'a+b.ts'), true);
  assert.equal(anyMatch(['a+b.ts'], 'aab.ts'), false);
});
