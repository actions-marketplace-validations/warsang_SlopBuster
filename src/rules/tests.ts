import { defineRule, finding } from '../core/registry.ts';
import type { Finding, SourceFile } from '../core/types.ts';
import { indexOfMatchingParen, makeLocator, sourceFiles, testFiles } from './helpers.ts';

const FOCUS_PATTERNS: readonly { readonly pattern: RegExp; readonly label: string }[] = [
  { pattern: /\.only\s*\(/, label: '.only' },
  { pattern: /\.skip\s*\(/, label: '.skip' },
  { pattern: /\bxit\s*\(/, label: 'xit' },
  { pattern: /\bxdescribe\s*\(/, label: 'xdescribe' },
  { pattern: /\bxcontext\s*\(/, label: 'xcontext' },
  { pattern: /\.todo\s*\(/, label: '.todo' },
  { pattern: /\.failing\s*\(/, label: '.failing' },
  { pattern: /@pytest\.mark\.(skip|xfail)\b/, label: 'pytest skip marker' },
  { pattern: /@unittest\.skip\b/, label: 'unittest skip decorator' },
  { pattern: /#\[ignore\]/, label: '#[ignore]' },
  { pattern: /\bt\.Skip\w*\s*\(/, label: 't.Skip' },
];

const ASSERTION_TOKENS: readonly RegExp[] = [
  /\bexpect\s*\(/,
  /\bassert\w*\b/,
  /\bexpect\s*\{/,
  /\.should\b/,
  /\brequire\.[A-Za-z]+\s*\(/,
  /\bt\.(Error|Fatal|Fail)\w*\s*\(/,
  /\bassert_eq!|\bassert_ne!|\bassert!/,
  /\bverify\s*\(/,
  /\bcheck\.(That|Equal|DeepEqual)\s*\(/,
];

const TRIVIAL_ASSERTION =
  /expect\s*\(\s*(?<left>[^(),]*(?:\([^()]*\))?[^(),]*)\s*\)\s*\.\s*(?<matcher>toBe|toEqual|toStrictEqual|toMatchObject)\s*\(\s*(?<right>[^(),]*(?:\([^()]*\))?[^(),]*)\s*\)/g;

const LITERAL_ONLY = /^(?:true|false|null|undefined|0|1|-1|0n|""|''|``|\[\]|\{\})$/;

function normalizeToken(value: string): string {
  return value.replace(/\s+/g, '');
}

function isTestModule(file: SourceFile): boolean {
  return file.isTest && (file.language === 'ts' || file.language === 'js' || file.language === 'py' || file.language === 'go' || file.language === 'rs');
}

defineRule({
  id: 'SB302',
  title: 'focused-or-skipped-test',
  category: 'tests',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 3,
  summary: 'A test is marked to run alone or not at all.',
  why: '`.only` silently disables the rest of the suite, so a red build goes green while coverage drops. `.skip` and `.todo` are a test that asserts nothing, sitting where a reader expects proof.',
  fix: 'Remove the marker. If the test must wait, delete it and record the gap as a `shortcut:` deferral that names the trigger, or fix the code it cannot pass against.',
  check: (ctx) => {
    const rule = ctx.rule('SB302');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of testFiles(ctx)) {
      if (!isTestModule(file)) continue;
      const scan = ctx.scan(file);
      const locator = makeLocator(scan.masked);
      for (const entry of FOCUS_PATTERNS) {
        const pattern = new RegExp(entry.pattern.source, 'g');
        let match = pattern.exec(scan.masked);
        while (match !== null) {
          output.push(
            finding(rule, `test marked ${entry.label}`, rule.fix, {
              file: file.path,
              line: locator(match.index),
              evidence: entry.label,
            }),
          );
          match = pattern.exec(scan.masked);
        }
      }
    }
    return output;
  },
});

defineRule({
  id: 'SB303',
  title: 'assertion-free-test',
  category: 'tests',
  class: 'budgeted',
  severity: 'warning',
  weight: 2,
  budget: 3,
  budgetMode: 'per-kloc',
  summary: 'A test case runs code but asserts nothing about it.',
  why: 'A test without an assertion cannot fail for the reason it exists. It inflates the test count, makes coverage look healthy, and catches nothing.',
  fix: 'Add the assertion that would fail if the behaviour broke. If the test only exists to raise coverage, delete it: the number it feeds is not evidence.',
  check: (ctx) => {
    const rule = ctx.rule('SB303');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of testFiles(ctx)) {
      if (!isTestModule(file)) continue;
      const scan = ctx.scan(file);
      const locator = makeLocator(scan.masked);
      if (file.language === 'py') {
        const lines = scan.masked.split('\n');
        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index] as string;
          if (!/^\s*(?:async\s+)?def\s+test_?\w*\s*\(/.test(line)) continue;
          const indent = (line.match(/^\s*/)?.[0].length ?? 0);
          let hasAssertion = false;
          let cursor = index + 1;
          while (cursor < lines.length) {
            const bodyLine = lines[cursor] as string;
            if (bodyLine.trim() !== '' && (bodyLine.match(/^\s*/)?.[0].length ?? 0) <= indent) break;
            if (ASSERTION_TOKENS.some((token) => token.test(bodyLine))) hasAssertion = true;
            cursor += 1;
          }
          if (hasAssertion) continue;
          output.push(
            finding(rule, 'test function contains no assertion', rule.fix, {
              file: file.path,
              line: index + 1,
            }),
          );
        }
        continue;
      }
      const callPattern = /\b(?:it|test|specify)\s*\(/g;
      let match = callPattern.exec(scan.masked);
      while (match !== null) {
        const openParen = match.index + match[0].length - 1;
        const closeParen = indexOfMatchingParen(scan.masked, openParen);
        if (closeParen === -1) {
          match = callPattern.exec(scan.masked);
          continue;
        }
        const body = scan.masked.slice(openParen + 1, closeParen);
        const hasAssertion = ASSERTION_TOKENS.some((token) => token.test(body)) || /\bthrow\b/.test(body);
        if (!hasAssertion) {
          output.push(
            finding(rule, 'test case contains no assertion', rule.fix, {
              file: file.path,
              line: locator(match.index),
            }),
          );
        }
        callPattern.lastIndex = closeParen;
        match = callPattern.exec(scan.masked);
      }
    }
    return output;
  },
});

defineRule({
  id: 'SB304',
  title: 'trivial-assertion',
  category: 'tests',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 2,
  summary: 'An assertion compares a value to itself or to a literal it already is.',
  why: '`expect(true).toBe(true)` passes no matter what the code does. It is the shape a test takes when the author needed a green tick and nothing else.',
  fix: 'Assert on the value the code under test produced, against the value it must produce.',
  check: (ctx) => {
    const rule = ctx.rule('SB304');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of testFiles(ctx)) {
      if (!isTestModule(file)) continue;
      const text = ctx.read(file);
      const locator = makeLocator(text);
      TRIVIAL_ASSERTION.lastIndex = 0;
      let match = TRIVIAL_ASSERTION.exec(text);
      while (match !== null) {
        const left = normalizeToken(match.groups?.left ?? '');
        const right = normalizeToken(match.groups?.right ?? '');
        const identical = left !== '' && left === right;
        const bothLiteral = LITERAL_ONLY.test(left) && LITERAL_ONLY.test(right);
        if (identical || bothLiteral) {
          output.push(
            finding(rule, `assertion compares ${left || 'nothing'} to ${right || 'nothing'}`, rule.fix, {
              file: file.path,
              line: locator(match.index),
              evidence: match[0],
            }),
          );
        }
        match = TRIVIAL_ASSERTION.exec(text);
      }
      if (/^\s*assert\s+(?:True|1)\s*$/m.test(text)) {
        output.push(finding(rule, 'assertion asserts a constant', rule.fix, { file: file.path, line: 1 }));
      }
    }
    return output;
  },
});

defineRule({
  id: 'SB305',
  title: 'missing-tests',
  category: 'tests',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 2,
  summary: 'The scope has source files but no meaningful test coverage of them.',
  why: 'Ponytail measured it: without a rule that insists, 68% of risky logic ships with a test; with it, 98%. A repo with no tests has no gate that can tell working code from broken code.',
  fix: 'Add one test per risky unit: a branch, a parser, money, security, a data write. One good test beats a coverage target.',
  options: [
    { name: 'minSourceFiles', type: 'number', default: 3, doc: 'Source-file count below which the rule stays silent.' },
    { name: 'minTestRatio', type: 'number', default: 0.15, doc: 'Required test-file to source-file ratio.' },
  ],
  check: (ctx, options) => {
    const rule = ctx.rule('SB305');
    if (rule === undefined) return [];
    const sources = sourceFiles(ctx).filter((file) => !file.isConfig);
    const tests = testFiles(ctx);
    const minSourceFiles = typeof options.minSourceFiles === 'number' ? options.minSourceFiles : 3;
    const minTestRatio = typeof options.minTestRatio === 'number' ? options.minTestRatio : 0.15;
    if (sources.length < minSourceFiles) return [];
    const ratio = tests.length / sources.length;
    if (ratio >= minTestRatio) return [];
    return [
      finding(
        rule,
        `${sources.length} source files but ${tests.length} test files (ratio ${ratio.toFixed(2)}, required ${minTestRatio})`,
        rule.fix,
        { file: sources[0]?.path, line: 1 },
      ),
    ];
  },
});
