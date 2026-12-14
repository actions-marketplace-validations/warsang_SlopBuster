import { defineRule, finding } from '../core/registry.ts';
import type { Finding } from '../core/types.ts';
import { codeFiles, makeLocator, normalizeLine } from './helpers.ts';

interface WindowLocation {
  readonly file: string;
  readonly line: number;
  readonly index: number;
}

interface FileWindows {
  readonly file: string;
  readonly lines: readonly { readonly text: string; readonly line: number }[];
}

const FIXTURE_PATH = /(^|\/)(fixtures?|__snapshots__|__fixtures__|testdata|test-data|golden)\//i;

function significantLines(text: string, masked: string): readonly { readonly text: string; readonly line: number }[] {
  const rawLines = text.split(/\r\n|\r|\n/);
  const maskedLines = masked.split(/\r\n|\r|\n/);
  const output: { text: string; line: number }[] = [];
  for (let index = 0; index < rawLines.length; index += 1) {
    const maskedLine = maskedLines[index] ?? '';
    if (maskedLine.trim() === '') continue;
    const normalized = normalizeLine(rawLines[index] as string);
    if (normalized === '') continue;
    output.push({ text: normalized, line: index + 1 });
  }
  return output;
}

defineRule({
  id: 'SB401',
  title: 'duplicate-block',
  category: 'duplication',
  class: 'budgeted',
  severity: 'warning',
  weight: 2,
  budget: 6,
  budgetMode: 'per-kloc',
  summary: 'The same run of lines appears in more than one place.',
  why: 'Two copies of the same logic must be changed together and never are. One copy gets the fix, the other keeps the bug, and no test compares them. This is the most common shape of generated code that was asked to "add a similar thing".',
  fix: 'Extract the run into one named function or module and call it from both places. If the two copies must diverge, make that explicit in the names rather than in the bodies.',
  options: [
    { name: 'minLines', type: 'number', default: 6, doc: 'Smallest run of identical lines that counts as a duplicate.' },
    { name: 'minChars', type: 'number', default: 60, doc: 'Minimum non-space characters in the run, which filters out brace-only matches.' },
  ],
  check: (ctx, options) => {
    const rule = ctx.rule('SB401');
    if (rule === undefined) return [];
    const minLines = Math.max(2, typeof options.minLines === 'number' ? options.minLines : 6);
    const minChars = typeof options.minChars === 'number' ? options.minChars : 60;
    const maxLines = Math.max(minLines, ctx.config.maxDuplicateBlockLines);
    const files: FileWindows[] = [];
    for (const file of codeFiles(ctx)) {
      if (file.isDoc || FIXTURE_PATH.test(file.path)) continue;
      const scan = ctx.scan(file);
      const lines = significantLines(scan.text, scan.masked).slice(0, 20_000);
      if (lines.length < minLines) continue;
      files.push({ file: file.path, lines });
    }
    const groups = new Map<string, WindowLocation[]>();
    for (const entry of files) {
      const limit = Math.min(maxLines, entry.lines.length - minLines + 1);
      for (let index = 0; index < limit; index += 1) {
        const window = entry.lines.slice(index, index + minLines);
        const joined = window.map((item) => item.text).join('\n');
        if (joined.replace(/\s/g, '').length < minChars) continue;
        const existing = groups.get(joined);
        if (existing === undefined) {
          groups.set(joined, [{ file: entry.file, line: window[0]?.line ?? 1, index }]);
          continue;
        }
        existing.push({ file: entry.file, line: window[0]?.line ?? 1, index });
      }
    }
    const output: Finding[] = [];
    const reported = new Set<string>();
    for (const [joined, locations] of groups) {
      if (locations.length < 2) continue;
      const distinctFiles = new Set(locations.map((location) => location.file));
      const sameFile = distinctFiles.size === 1;
      if (sameFile) {
        const sorted = [...locations].sort((left, right) => left.index - right.index);
        let adjacent = false;
        for (let index = 1; index < sorted.length; index += 1) {
          if ((sorted[index] as WindowLocation).index - (sorted[index - 1] as WindowLocation).index < minLines) {
            adjacent = true;
            break;
          }
        }
        if (!adjacent) continue;
      }
      const first = locations[0] as WindowLocation;
      const key = `${first.file}:${first.line}:${joined.slice(0, 24)}`;
      if (reported.has(key)) continue;
      const previousStart = first.index > 0 ? files.find((entry) => entry.file === first.file)?.lines.slice(first.index - 1, first.index - 1 + minLines).map((item) => item.text).join('\n') : undefined;
      if (previousStart !== undefined && groups.has(previousStart)) continue;
      reported.add(key);
      const others = locations
        .filter((location) => location !== first)
        .slice(0, 3)
        .map((location) => `${location.file}:${location.line}`)
        .join(', ');
      output.push(
        finding(
          rule,
          `${minLines} identical lines also appear at ${others}`,
          rule.fix,
          {
            file: first.file,
            line: first.line,
            evidence: joined.split('\n').slice(0, 2).join(' / '),
          },
        ),
      );
      if (output.length >= 20) break;
    }
    return output;
  },
});

defineRule({
  id: 'SB402',
  title: 'duplicated-literal',
  category: 'duplication',
  class: 'advisory',
  severity: 'info',
  weight: 1,
  summary: 'The same literal string appears in several places across the scope.',
  why: 'A repeated magic string is a fact with several owners. When one copy changes, the others silently disagree, and nothing fails until a user notices.',
  fix: 'Give it one name next to the code that owns it, and import that name everywhere else.',
  check: (ctx) => {
    const rule = ctx.rule('SB402');
    if (rule === undefined) return [];
    interface LiteralRecord {
      readonly files: Set<string>;
      count: number;
      readonly line: number;
      readonly file: string;
    }
    const occurrences = new Map<string, LiteralRecord>();
    const literalPattern = /(?<![\w$])(["'])(?<text>[^"'\\\n]{8,80})\1/g;
    for (const file of codeFiles(ctx)) {
      if (file.isTest || file.isDoc) continue;
      const scan = ctx.scan(file);
      const locator = makeLocator(scan.text);
      const lines = scan.text.split(/\r\n|\r|\n/);
      literalPattern.lastIndex = 0;
      let match = literalPattern.exec(scan.text);
      while (match !== null) {
        const value = match.groups?.text ?? '';
        const line = locator(match.index);
        const source = lines[line - 1] ?? '';
        const skip = /\b(import|from|require|use)\b/.test(source) || /^[a-z-]+$/.test(value);
        if (!skip) {
          const existing = occurrences.get(value);
          if (existing === undefined) {
            occurrences.set(value, { files: new Set([file.path]), count: 1, line, file: file.path });
          } else {
            existing.files.add(file.path);
            existing.count += 1;
          }
        }
        match = literalPattern.exec(scan.text);
      }
    }
    const output: Finding[] = [];
    for (const [value, entry] of occurrences) {
      if (entry.files.size < 2 || entry.count < 3) continue;
      output.push(
        finding(rule, `literal "${value.slice(0, 40)}" appears ${entry.count} times in ${entry.files.size} files`, rule.fix, {
          file: entry.file,
          line: entry.line,
          evidence: value,
        }),
      );
      if (output.length >= 10) break;
    }
    return output;
  },
});
