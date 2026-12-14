import { defineRule, finding } from '../core/registry.ts';
import type { Finding } from '../core/types.ts';
import { codeFiles, indexOfMatchingBrace, indexOfMatchingParen, makeLocator } from './helpers.ts';

interface Span {
  readonly start: number;
  readonly end: number;
}

defineRule({
  id: 'SB501',
  title: 'oversized-file',
  category: 'structure',
  class: 'advisory',
  severity: 'info',
  weight: 1,
  summary: 'A source file is long enough that a reviewer cannot hold it in their head.',
  why: 'A file this long is normally several files that were never separated. Every edit risks touching unrelated behaviour, and no reviewer reads the whole thing, so a regression can land in the part they skipped.',
  fix: 'Find the seams: the groups of functions that only talk to each other. Move one group into its own module and re-export what callers need.',
  options: [
    { name: 'maxLines', type: 'number', default: 600, doc: 'Line count above which the file is reported.' },
  ],
  check: (ctx, options) => {
    const rule = ctx.rule('SB501');
    if (rule === undefined) return [];
    const maxLines = typeof options.maxLines === 'number' ? options.maxLines : 600;
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      if (file.isDoc || file.isTest) continue;
      if (file.lines <= maxLines) continue;
      output.push(
        finding(rule, `file is ${file.lines} lines (limit ${maxLines})`, rule.fix, {
          file: file.path,
          line: 1,
        }),
      );
    }
    return output;
  },
});

defineRule({
  id: 'SB502',
  title: 'oversized-function',
  category: 'structure',
  class: 'advisory',
  severity: 'info',
  weight: 1,
  summary: 'One function body is long enough to hide a branch nobody tested.',
  why: 'Length is a proxy for the number of paths a reader must hold at once. Past a screen or two, the branches stop being reviewed and start being trusted.',
  fix: 'Extract the parts that need a name: a validation step, a mapping, an error branch. Split by job, never by line count, and never into helpers that exist only to shorten the function.',
  options: [
    { name: 'maxLines', type: 'number', default: 80, doc: 'Body length in lines above which the function is reported.' },
  ],
  check: (ctx, options) => {
    const rule = ctx.rule('SB502');
    if (rule === undefined) return [];
    const maxLines = typeof options.maxLines === 'number' ? options.maxLines : 80;
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      if (file.language !== 'ts' && file.language !== 'js') continue;
      if (file.isDoc) continue;
      const scan = ctx.scan(file);
      const locator = makeLocator(scan.masked);
      const candidates = functionSpans(scan.masked);
      const seen = new Set<number>();
      for (const candidate of candidates) {
        const startLine = locator(candidate.start);
        if (seen.has(startLine)) continue;
        const length = locator(candidate.end) - startLine + 1;
        if (length <= maxLines) continue;
        seen.add(startLine);
        output.push(
          finding(rule, `function body is ${length} lines (limit ${maxLines})`, rule.fix, {
            file: file.path,
            line: startLine,
          }),
        );
        if (output.length >= 25) return output;
      }
    }
    return output;
  },
});

const FUNCTION_PATTERNS: readonly RegExp[] = [
  /\bfunction\s*\*?\s*[\w$]*\s*\(/g,
  /\b(?:const|let|var)\s+[\w$]+\s*(?::[^=]+)?=\s*(?:async\s*)?(?:<[^>]*>\s*)?\([^)]*\)\s*(?::[^{=]+)?=>\s*\{/g,
  /\b(?:async\s+)?(?:static\s+)?(?:get\s+|set\s+)?[\w$]+\s*\([^()]*\)\s*(?::[^{;]+)?\{/g,
];

function functionSpans(masked: string): readonly Span[] {
  const candidates: Span[] = [];
  for (const pattern of FUNCTION_PATTERNS) {
    pattern.lastIndex = 0;
    let match = pattern.exec(masked);
    while (match !== null) {
      const parenIndex = masked.indexOf('(', match.index);
      if (parenIndex !== -1) {
        const closeParen = indexOfMatchingParen(masked, parenIndex);
        if (closeParen !== -1) {
          const braceIndex = masked.indexOf('{', closeParen);
          if (braceIndex !== -1 && braceIndex - closeParen < 120) {
            const closeBrace = indexOfMatchingBrace(masked, braceIndex);
            if (closeBrace !== -1) candidates.push({ start: match.index, end: closeBrace });
          }
        }
      }
      match = pattern.exec(masked);
    }
  }
  return candidates.filter(
    (candidate) =>
      !candidates.some(
        (other) => other.start < candidate.start && other.end > candidate.end,
      ),
  );
}

const CONTROL_KEYWORD = /\b(if|for|while|switch|catch|try|else|do|case|finally|match|loop)\b/;

function controlAncestors(
  lines: readonly string[],
  depths: readonly number[],
  start: number,
  required: number,
): boolean {
  if (required <= 0) return true;
  let hits = 0;
  let want = (depths[start] as number) - 1;
  for (let index = start - 1; index >= 0 && hits < required; index -= 1) {
    const depth = depths[index];
    if (depth === undefined || depth > want) continue;
    if (CONTROL_KEYWORD.test(lines[index] as string)) hits += 1;
    want = depth - 1;
  }
  return hits >= required;
}

defineRule({
  id: 'SB503',
  title: 'deep-nesting',
  category: 'structure',
  class: 'advisory',
  severity: 'info',
  weight: 1,
  summary: 'Control flow is nested deeply enough that the reader must track many conditions at once.',
  why: 'Each level of nesting adds a condition the reader must hold. Generated code tends to nest rather than return early, because nesting is the shape that is easy to produce and hard to read.',
  fix: 'Invert the conditions and return early, or extract the inner block into a function whose name states its job.',
  options: [
    { name: 'maxDepth', type: 'number', default: 8, doc: 'Indentation levels above which the region is reported.' },
    { name: 'indentWidth', type: 'number', default: 2, doc: 'Characters per indent level used to compute depth.' },
    { name: 'minLines', type: 'number', default: 3, doc: 'Consecutive lines at that depth before the region counts.' },
    {
      name: 'minControlAncestors',
      type: 'number',
      default: 2,
      doc: 'Control-flow branches the nesting must pass through. 0 counts nested object literals as nesting too.',
    },
  ],
  check: (ctx, options) => {
    const rule = ctx.rule('SB503');
    if (rule === undefined) return [];
    const maxDepth = typeof options.maxDepth === 'number' ? options.maxDepth : 8;
    const indentWidth = Math.max(1, typeof options.indentWidth === 'number' ? options.indentWidth : 2);
    const minLines = Math.max(1, typeof options.minLines === 'number' ? options.minLines : 3);
    const requiredAncestors =
      typeof options.minControlAncestors === 'number' ? options.minControlAncestors : 2;
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      if (file.isDoc || file.isTest) continue;
      const scan = ctx.scan(file);
      const lines = scan.masked.split(/\r\n|\r|\n/);
      const depths = lines.map((line) => {
        const indent = (line.match(/^[ \t]*/)?.[0] ?? '').replaceAll('\t', ' '.repeat(indentWidth)).length;
        return Math.floor(indent / indentWidth);
      });
      let runStart = -1;
      let runLength = 0;
      for (let index = 0; index <= lines.length; index += 1) {
        const line = lines[index];
        const depth = depths[index];
        if (line !== undefined && depth !== undefined && line.trim() !== '' && depth >= maxDepth) {
          if (runStart === -1) runStart = index;
          runLength += 1;
          continue;
        }
        if (
          runStart !== -1 &&
          runLength >= minLines &&
          controlAncestors(lines, depths, runStart, requiredAncestors)
        ) {
          output.push(
            finding(rule, `${runLength} lines nested ${maxDepth}+ levels deep`, rule.fix, {
              file: file.path,
              line: runStart + 1,
            }),
          );
          if (output.length >= 20) return output;
        }
        runStart = -1;
        runLength = 0;
      }
    }
    return output;
  },
});
