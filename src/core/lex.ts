import type { Dialect, ImportedScan, Language, ScanComment, ScanSegment } from './types.ts';
import { dialectOf, isCodeDialect } from './dialects.ts';

const REGEX_LANGUAGES: ReadonlySet<Language> = new Set<Language>(['ts', 'js']);

const REGEX_PREFIX_CHARS = new Set([
  '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '~', '^', '<', '>',
]);

const REGEX_PREFIX_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'case', 'delete', 'void', 'throw', 'new', 'do', 'else', 'yield', 'await',
]);

const IDENTIFIER_CHAR = /[A-Za-z0-9_$]/;

interface ScanState {
  readonly text: string;
  readonly chars: string[];
  readonly length: number;
  readonly starts: readonly number[];
  readonly comments: ScanComment[];
  readonly strings: ScanSegment[];
}

function lineStartsOf(text: string): readonly number[] {
  const starts: number[] = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

function positionAt(starts: readonly number[], index: number): { line: number; column: number } {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((starts[mid] as number) <= index) low = mid;
    else high = mid - 1;
  }
  return { line: low + 1, column: index - (starts[low] as number) + 1 };
}

function maskRange(chars: string[], start: number, end: number): void {
  for (let index = start; index < end; index += 1) {
    if (chars[index] !== '\n') chars[index] = ' ';
  }
}

function isRegexPosition(chars: readonly string[], index: number): boolean {
  let cursor = index - 1;
  while (cursor >= 0 && /\s/.test(chars[cursor] as string)) cursor -= 1;
  if (cursor < 0) return true;
  const char = chars[cursor] as string;
  if (REGEX_PREFIX_CHARS.has(char)) return true;
  if (!IDENTIFIER_CHAR.test(char)) return false;
  let start = cursor;
  while (start >= 0 && IDENTIFIER_CHAR.test(chars[start] as string)) start -= 1;
  return REGEX_PREFIX_KEYWORDS.has(chars.slice(start + 1, cursor + 1).join(''));
}

function recordComment(state: ScanState, kind: ScanComment['kind'], start: number, end: number): void {
  const from = positionAt(state.starts, start);
  const to = positionAt(state.starts, Math.max(start, end - 1));
  state.comments.push({
    kind,
    text: state.text.slice(start, end),
    line: from.line,
    column: from.column,
    endLine: to.line,
  });
}

function recordString(state: ScanState, kind: ScanSegment['kind'], start: number, end: number): void {
  const from = positionAt(state.starts, start);
  state.strings.push({ kind, text: state.text.slice(start, end), line: from.line, column: from.column });
}

function consumeLine(state: ScanState, index: number, from: number): number {
  let cursor = index + from;
  while (cursor < state.length && state.text[cursor] !== '\n') cursor += 1;
  recordComment(state, 'line', index, cursor);
  maskRange(state.chars, index, cursor);
  return cursor;
}

function consumeBlock(state: ScanState, index: number): number {
  let cursor = index + 2;
  while (cursor < state.length && !(state.text[cursor] === '*' && state.text[cursor + 1] === '/')) cursor += 1;
  cursor = Math.min(state.length, cursor + 2);
  recordComment(state, 'block', index, cursor);
  maskRange(state.chars, index, cursor);
  return cursor;
}

function consumeQuoted(state: ScanState, index: number, quote: string, kind: ScanSegment['kind']): number {
  let cursor = index + 1;
  while (cursor < state.length) {
    const char = state.text[cursor];
    if (char === '\\') {
      cursor += 2;
      continue;
    }
    if (char === quote) {
      cursor += 1;
      break;
    }
    if (char === '\n' && quote !== '`') break;
    cursor += 1;
  }
  recordString(state, kind, index, cursor);
  maskRange(state.chars, index, cursor);
  return cursor;
}

function consumeTriple(state: ScanState, index: number, quote: string): number {
  let cursor = index + 3;
  while (cursor < state.length) {
    if (state.text.startsWith(quote, cursor)) {
      cursor += 3;
      break;
    }
    if (state.text[cursor] === '\\') {
      cursor += 2;
      continue;
    }
    cursor += 1;
  }
  recordComment(state, 'docstring', index, cursor);
  maskRange(state.chars, index, cursor);
  return cursor;
}

function consumeRegex(state: ScanState, index: number): number {
  let cursor = index + 1;
  let inClass = false;
  while (cursor < state.length) {
    const char = state.text[cursor];
    if (char === '\\') {
      cursor += 2;
      continue;
    }
    if (char === '\n') return -1;
    if (char === '[') inClass = true;
    else if (char === ']') inClass = false;
    else if (char === '/' && !inClass) {
      cursor += 1;
      while (cursor < state.length && /[a-z]/.test(state.text[cursor] as string)) cursor += 1;
      recordString(state, 'regex', index, cursor);
      maskRange(state.chars, index, cursor);
      return cursor;
    }
    cursor += 1;
  }
  return -1;
}

export function scanSource(
  text: string,
  language: Language,
  dialect: Dialect = dialectOf(language),
): ImportedScan {
  if (!isCodeDialect(dialect)) {
    return { text, masked: text, comments: [], strings: [] };
  }
  const state: ScanState = {
    text,
    chars: text.split(''),
    length: text.length,
    starts: lineStartsOf(text),
    comments: [],
    strings: [],
  };
  const cLike = dialect === 'c-like';
  const python = dialect === 'python';
  const shell = dialect === 'hash';
  const regexLanguage = REGEX_LANGUAGES.has(language);
  let index = 0;
  while (index < state.length) {
    const char = text[index];
    if (char === '/' && cLike && text[index + 1] === '/') {
      index = consumeLine(state, index, 2);
      continue;
    }
    if (char === '/' && cLike && text[index + 1] === '*') {
      index = consumeBlock(state, index);
      continue;
    }
    if (char === '#' && (python || shell)) {
      const previous = index > 0 ? (text[index - 1] as string) : '';
      const startsWord = index === 0 || /[\s;&|()]/.test(previous);
      if (python || startsWord) {
        index = consumeLine(state, index, 1);
        continue;
      }
    }
    if (python && (text.startsWith('"""', index) || text.startsWith("'''", index))) {
      index = consumeTriple(state, index, text.slice(index, index + 3));
      continue;
    }
    if (char === '"' || char === "'") {
      index = consumeQuoted(state, index, char, 'string');
      continue;
    }
    if (char === '`' && regexLanguage) {
      index = consumeQuoted(state, index, '`', 'template');
      continue;
    }
    if (char === '/' && regexLanguage && isRegexPosition(state.chars, index)) {
      const next = consumeRegex(state, index);
      if (next !== -1) {
        index = next;
        continue;
      }
    }
    index += 1;
  }
  return { text, masked: state.chars.join(''), comments: state.comments, strings: state.strings };
}

export function splitLines(text: string): readonly string[] {
  return text.split(/\r\n|\r|\n/);
}
