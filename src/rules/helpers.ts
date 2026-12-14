import type { RuleContext, ScanComment, SourceFile } from '../core/types.ts';
import { CODE_LANGUAGES } from '../core/walk.ts';

export function codeFiles(ctx: RuleContext): readonly SourceFile[] {
  return ctx.files.filter((file) => file.inScope && CODE_LANGUAGES.has(file.language));
}

export function sourceFiles(ctx: RuleContext): readonly SourceFile[] {
  return ctx.files.filter((file) => file.inScope && CODE_LANGUAGES.has(file.language) && !file.isTest);
}

export function testFiles(ctx: RuleContext): readonly SourceFile[] {
  return ctx.files.filter((file) => file.inScope && CODE_LANGUAGES.has(file.language) && file.isTest);
}

export function makeLocator(text: string): (index: number) => number {
  const starts: number[] = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1);
  }
  return (index: number): number => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if ((starts[mid] as number) <= index) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };
}

export function commentBody(comment: ScanComment): string {
  if (comment.kind === 'docstring') return comment.text.slice(3, Math.max(3, comment.text.length - 3));
  if (comment.text.startsWith('//')) return comment.text.slice(2);
  if (comment.text.startsWith('#')) return comment.text.slice(1);
  if (comment.text.startsWith('/*')) return comment.text.slice(2, Math.max(2, comment.text.lastIndexOf('*/')));
  return comment.text;
}

export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function normalizeLine(line: string): string {
  return line.replace(/\s+/g, ' ').trim();
}

export function indexOfMatchingBrace(masked: string, openIndex: number): number {
  let depth = 0;
  for (let index = openIndex; index < masked.length; index += 1) {
    const char = masked[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

export function indexOfMatchingParen(masked: string, openIndex: number): number {
  let depth = 0;
  for (let index = openIndex; index < masked.length; index += 1) {
    const char = masked[index];
    if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}
