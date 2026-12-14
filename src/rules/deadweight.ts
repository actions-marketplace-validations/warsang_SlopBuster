import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineRule, finding } from '../core/registry.ts';
import { DEPENDENCY_DIRECTORY, GIT_DIRECTORY, MANIFEST_FILENAME } from '../core/literals.ts';
import type { Finding, ImportedScan, Rule, SourceFile } from '../core/types.ts';
import { codeFiles, indexOfMatchingBrace, indexOfMatchingParen, makeLocator } from './helpers.ts';

const CATCH_PATTERN = /\bcatch\s*(?:\([^)]*\))?\s*\{/g;
const CATCH_CHAIN = /\.catch\s*\(/g;
const SWALLOW_ARG =
  /^(?:\(\s*[\w$]*\s*\)\s*=>\s*\{\s*\}|\(\s*[\w$]*\s*\)\s*=>\s*(?:undefined|null|void 0)|console\.(?:log|error|warn|debug)|\(\s*\)\s*=>\s*\{\s*\})$/;

const PY_SWALLOW = /^(pass|continue|return\s*(None)?)$/;

function emptyCatchBlocks(scan: ImportedScan): readonly number[] {
  const indexes: number[] = [];
  CATCH_PATTERN.lastIndex = 0;
  let match = CATCH_PATTERN.exec(scan.masked);
  while (match !== null) {
    const openBrace = match.index + match[0].length - 1;
    const closeBrace = indexOfMatchingBrace(scan.masked, openBrace);
    if (closeBrace !== -1 && scan.masked.slice(openBrace + 1, closeBrace).trim() === '') {
      indexes.push(match.index);
    }
    match = CATCH_PATTERN.exec(scan.masked);
  }
  return indexes;
}

function swallowedRejections(scan: ImportedScan): readonly number[] {
  const indexes: number[] = [];
  CATCH_CHAIN.lastIndex = 0;
  let chain = CATCH_CHAIN.exec(scan.masked);
  while (chain !== null) {
    const openParen = chain.index + chain[0].length - 1;
    const closeParen = indexOfMatchingParen(scan.masked, openParen);
    if (closeParen !== -1 && SWALLOW_ARG.test(scan.masked.slice(openParen + 1, closeParen).trim())) {
      indexes.push(chain.index);
    }
    chain = CATCH_CHAIN.exec(scan.masked);
  }
  return indexes;
}

function pythonSwallows(scan: ImportedScan): readonly number[] {
  const lines = scan.masked.split(/\r\n|\r|\n/);
  const indexes: number[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string;
    const exceptMatch = /^(\s*)except\b[^:]*:\s*(.*)$/.exec(line);
    if (exceptMatch === null) continue;
    const indent = (exceptMatch[1] as string).length;
    const inline = (exceptMatch[2] as string).trim();
    if (inline !== '') {
      if (PY_SWALLOW.test(inline)) indexes.push(index);
      continue;
    }
    const body: string[] = [];
    let cursor = index + 1;
    while (cursor < lines.length) {
      const bodyLine = lines[cursor] as string;
      if (bodyLine.trim() !== '') {
        const bodyIndent = (bodyLine.match(/^[ \t]*/)?.[0] ?? '').length;
        if (bodyIndent <= indent) break;
        body.push(bodyLine.trim());
      }
      cursor += 1;
    }
    if (body.length > 0 && body.every((entry) => PY_SWALLOW.test(entry))) indexes.push(index);
  }
  return indexes;
}

function catchFindings(rule: Rule, file: SourceFile, scan: ImportedScan, language: 'js' | 'py'): readonly Finding[] {
  const locator = makeLocator(scan.masked);
  const output: Finding[] = [];
  if (language === 'js') {
    for (const index of emptyCatchBlocks(scan)) {
      output.push(finding(rule, 'catch block is empty', rule.fix, { file: file.path, line: locator(index) }));
    }
    for (const index of swallowedRejections(scan)) {
      output.push(
        finding(rule, 'promise rejection is swallowed', rule.fix, {
          file: file.path,
          line: locator(index),
          evidence: scan.masked.slice(index, index + 20),
        }),
      );
    }
    return output;
  }
  for (const index of pythonSwallows(scan)) {
    output.push(finding(rule, 'except block discards the error', rule.fix, { file: file.path, line: index + 1 }));
  }
  return output;
}

defineRule({
  id: 'SB201',
  title: 'empty-catch',
  category: 'deadweight',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 3,
  summary: 'An error is caught and then discarded.',
  why: 'An empty catch is a decision to keep going after something failed, written without recording that a decision was made. The failure it hides is exactly the failure the operator needs to see.',
  fix: 'Rethrow with context, or convert the error into a typed failure the caller must handle, or delete the try/catch and let the error propagate. If ignoring the error is correct, say so in a doc and prove it with a test that pins the behaviour.',
  check: (ctx) => {
    const rule = ctx.rule('SB201');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      if (file.isDoc) continue;
      if (file.language === 'ts' || file.language === 'js') {
        output.push(...catchFindings(rule, file, ctx.scan(file), 'js'));
      } else if (file.language === 'py') {
        output.push(...catchFindings(rule, file, ctx.scan(file), 'py'));
      }
    }
    return output;
  },
});

const FUNCTION_WRAPPER =
  /\b(?:export\s+)?(?:async\s+)?function\s+(?<name>[\w$]+)\s*\((?<params>[^)]*)\)\s*(?::[^{]+)?\{\s*return\s+(?<call>[\w$.]+)\s*\((?<args>[^)]*)\)\s*;?\s*\}/g;
const ARROW_WRAPPER =
  /\b(?:export\s+)?const\s+(?<name>[\w$]+)\s*=\s*(?:async\s*)?\((?<params>[^)]*)\)\s*(?::[^{=]+)?=>\s*(?<call>[\w$.]+)\s*\((?<args>[^)]*)\)\s*;/g;

function argumentNames(list: string): readonly string[] {
  return list
    .split(',')
    .map((entry) => entry.split(/[:=]/)[0]?.trim() ?? '')
    .filter((entry) => entry !== '' && entry !== '...');
}

function isForwarding(params: readonly string[], args: readonly string[]): boolean {
  if (params.length === 0) return false;
  if (params.length !== args.length) return false;
  return params.every((param, index) => param === args[index]);
}

function forwardingFinding(
  rule: Rule,
  file: SourceFile,
  match: RegExpExecArray,
  locator: (index: number) => number,
  masked: string,
): Finding {
  const name = match.groups?.name ?? 'function';
  const target = match.groups?.call ?? 'another function';
  return finding(rule, `${name} only forwards its arguments to ${target}`, rule.fix, {
    file: file.path,
    line: locator(match.index),
    evidence: masked.slice(match.index, match.index + 80),
  });
}

defineRule({
  id: 'SB202',
  title: 'passthrough-wrapper',
  category: 'deadweight',
  class: 'advisory',
  severity: 'info',
  weight: 1,
  summary: 'A function exists only to call another function with the same arguments.',
  why: 'A pass-through adds a name to learn, a place to look, and a stack frame, and changes nothing. It is how a speculative abstraction starts: a seam for a variation that was never needed.',
  fix: 'Call the inner function directly and delete the wrapper. Add the wrapper back when it does something: type narrowing, a default, a validation, a renamed concept.',
  check: (ctx) => {
    const rule = ctx.rule('SB202');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      if (file.isDoc || file.isTest) continue;
      if (file.language !== 'ts' && file.language !== 'js') continue;
      const scan = ctx.scan(file);
      const locator = makeLocator(scan.masked);
      for (const pattern of [FUNCTION_WRAPPER, ARROW_WRAPPER]) {
        pattern.lastIndex = 0;
        let match = pattern.exec(scan.masked);
        while (match !== null) {
          const params = argumentNames(match.groups?.params ?? '');
          const args = argumentNames(match.groups?.args ?? '');
          if (isForwarding(params, args)) output.push(forwardingFinding(rule, file, match, locator, scan.masked));
          match = pattern.exec(scan.masked);
        }
      }
      if (output.length >= 20) return output;
    }
    return output;
  },
});

function collectPackageNames(root: string): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (relative: string, depth: number): void => {
    if (depth > 4) return;
    const directory = relative === '' ? root : join(root, relative);
    const manifest = join(directory, MANIFEST_FILENAME);
    if (existsSync(manifest)) {
      try {
        const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: unknown };
        if (typeof parsed.name === 'string') names.add(parsed.name);
      } catch {
        names.add('');
      }
    }
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name === DEPENDENCY_DIRECTORY || entry.name === GIT_DIRECTORY) continue;
      visit(relative === '' ? entry.name : `${relative}/${entry.name}`, depth + 1);
    }
  };
  visit('', 0);
  return names;
}

interface Manifest {
  readonly dependencies?: Readonly<Record<string, string>> | undefined;
  readonly devDependencies?: Readonly<Record<string, string>> | undefined;
}

function readManifest(root: string): Manifest | null {
  const manifestPath = join(root, MANIFEST_FILENAME);
  if (!existsSync(manifestPath)) return null;
  try {
    return JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
  } catch {
    return null;
  }
}

const NOT_A_USAGE_CONCERN: ReadonlySet<string> = new Set(['typescript', '@types/node']);

defineRule({
  id: 'SB203',
  title: 'unused-dependency',
  category: 'deadweight',
  class: 'budgeted',
  severity: 'warning',
  weight: 1.5,
  budget: 2,
  budgetMode: 'per-kloc',
  summary: 'A declared dependency is never imported.',
  why: 'An unused dependency is supply-chain surface with no benefit: it is installed, audited, and updated forever while contributing nothing. It is also the usual residue of a plan that changed.',
  fix: 'Remove it from the manifest and reinstall. If it is used only at build time through a config file, that file already proves it; if it is genuinely unused, delete it.',
  check: (ctx) => {
    const rule = ctx.rule('SB203');
    if (rule === undefined) return [];
    const manifest = readManifest(ctx.root);
    if (manifest === null) return [];
    const declared = new Set([
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {}),
    ]);
    if (declared.size === 0) return [];
    const localPackages = collectPackageNames(ctx.root);
    const corpus = ctx.files
      .filter((file) => file.bytes < 512 * 1024)
      .filter((file) => (file.path.split('/').pop() ?? '') !== MANIFEST_FILENAME)
      .map((file) => ctx.read(file))
      .join('\n');
    const output: Finding[] = [];
    for (const name of declared) {
      if (localPackages.has(name) || name.startsWith('@types/') || NOT_A_USAGE_CONCERN.has(name)) continue;
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`['"\`]${escaped}(?:/[^'"\`\\s]*)?['"\`]`).test(corpus)) continue;
      output.push(
        finding(rule, `dependency ${name} is declared but never imported`, rule.fix, {
          file: MANIFEST_FILENAME,
          line: 1,
        }),
      );
    }
    return output;
  },
});
