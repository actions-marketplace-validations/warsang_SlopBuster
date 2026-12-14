export interface CompiledPattern {
  readonly source: string;
  readonly negated: boolean;
  readonly dirOnly: boolean;
  readonly regex: RegExp;
}

const REGEX_SPECIAL = new Set(['.', '+', '^', '$', '(', ')', '|', '\\', '[', ']', '{', '}']);

function escapeChar(char: string): string {
  return REGEX_SPECIAL.has(char) ? `\\${char}` : char;
}

function expandBraces(pattern: string): readonly string[] {
  let open = -1;
  let depth = 0;
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (char === '{') {
      if (depth === 0) open = index;
      depth += 1;
      continue;
    }
    if (char === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && open >= 0) {
        const head = pattern.slice(0, open);
        const body = pattern.slice(open + 1, index);
        const tail = pattern.slice(index + 1);
        const options = splitTopLevel(body);
        if (options.length < 2) return [pattern];
        const expanded: string[] = [];
        for (const option of options) {
          for (const next of expandBraces(`${head}${option}${tail}`)) expanded.push(next);
        }
        return expanded;
      }
    }
  }
  return [pattern];
}

function splitTopLevel(body: string): readonly string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of body) {
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function translateSegment(pattern: string): string {
  let out = '';
  let index = 0;
  while (index < pattern.length) {
    const char = pattern[index];
    if (char === '\\' && index + 1 < pattern.length) {
      out += escapeChar(pattern[index + 1] as string);
      index += 2;
      continue;
    }
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        const before = index === 0 || pattern[index - 1] === '/';
        const afterSlash = pattern[index + 2] === '/';
        const atEnd = index + 2 === pattern.length;
        if (before && afterSlash) {
          out += '(?:[^/]+/)*';
          index += 3;
          continue;
        }
        if (before && atEnd) {
          out += '[\\s\\S]*';
          index += 2;
          continue;
        }
      }
      out += '[^/]*';
      index += 1;
      continue;
    }
    if (char === '?') {
      out += '[^/]';
      index += 1;
      continue;
    }
    if (char === '[') {
      const close = pattern.indexOf(']', index + 1);
      if (close === -1) {
        out += '\\[';
        index += 1;
        continue;
      }
      let body = pattern.slice(index + 1, close);
      let negate = false;
      if (body.startsWith('!') || body.startsWith('^')) {
        negate = true;
        body = body.slice(1);
      }
      const safe = body.replaceAll('\\', '\\\\');
      out += negate ? `[^/${safe}]` : `[${safe}]`;
      index = close + 1;
      continue;
    }
    out += escapeChar(char as string);
    index += 1;
  }
  return out;
}

export function compilePattern(rawPattern: string): CompiledPattern {
  const trimmed = rawPattern.trim();
  const negated = trimmed.startsWith('!');
  const withoutNegation = negated ? trimmed.slice(1) : trimmed;
  const normalized = withoutNegation.replaceAll('\\', '/').replace(/^\.\//, '');
  const dirOnly = normalized.endsWith('/');
  const bare = dirOnly ? normalized.slice(0, -1) : normalized;
  const anchored = bare.includes('/');
  const body = anchored ? bare.replace(/^\//, '') : `**/${bare}`;
  const alternatives = expandBraces(body).map(translateSegment);
  const source = alternatives.length === 1 ? (alternatives[0] as string) : `(?:${alternatives.join('|')})`;
  return {
    source: trimmed,
    negated,
    dirOnly,
    regex: new RegExp(`^${source}$`),
  };
}

export class Matcher {
  private readonly patterns: readonly CompiledPattern[];

  constructor(patterns: readonly string[] = []) {
    this.patterns = patterns.filter((pattern) => pattern.trim() !== '').map(compilePattern);
  }

  get isEmpty(): boolean {
    return this.patterns.length === 0;
  }

  matchPath(path: string): boolean {
    let ignored = false;
    for (const pattern of this.patterns) {
      if (!pattern.regex.test(path)) continue;
      ignored = !pattern.negated;
    }
    return ignored;
  }

  matchWithAncestors(path: string): boolean {
    if (this.matchPath(path)) return true;
    const segments = path.split('/');
    for (let index = 1; index < segments.length; index += 1) {
      const ancestor = segments.slice(0, index).join('/');
      if (this.matchPath(ancestor)) return true;
    }
    return false;
  }
}

export function anyMatch(patterns: readonly string[], path: string): boolean {
  if (patterns.length === 0) return false;
  return new Matcher(patterns).matchWithAncestors(path);
}
