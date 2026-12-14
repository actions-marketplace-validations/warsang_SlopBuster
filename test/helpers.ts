import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runEngine } from '../src/core/engine.ts';
import { resolveConfig, validateUserConfig } from '../src/core/config.ts';
import type { Baseline, Finding, RunResult, UserConfig } from '../src/core/types.ts';

export function createRepo(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'slopbuster-'));
  for (const [path, content] of Object.entries(files)) {
    const absolute = join(root, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content, 'utf8');
  }
  return root;
}

export function fixture(name: string): string {
  return readFileSync(new URL(`../testdata/${name}`, import.meta.url), 'utf8');
}

export function removeRepo(root: string): void {
  rmSync(root, { recursive: true, force: true });
}

export interface ScanOptions {
  readonly config?: UserConfig;
  readonly baseline?: Baseline | null;
  readonly ruleFilter?: readonly string[] | null;
  readonly strict?: boolean;
}

export async function scan(
  files: Readonly<Record<string, string>>,
  options: ScanOptions = {},
): Promise<RunResult> {
  const root = createRepo(files);
  try {
    const raw = validateUserConfig({ adapters: [], ...(options.config ?? {}) }, '<test>');
    const config = resolveConfig(raw, root.replaceAll('\\', '/'));
    const engine = await runEngine({
      root: config.root,
      config,
      baseline: options.baseline ?? null,
      gateFilter: ['slop'],
      ruleFilter: options.ruleFilter ?? null,
      noAdapters: true,
      noNative: false,
      strict: options.strict ?? false,
      log: () => undefined,
    });
    return engine.result;
  } finally {
    removeRepo(root);
  }
}

export function findingsFor(result: RunResult, rule: string): readonly Finding[] {
  return result.findings.filter((finding) => finding.rule === rule);
}

export function ruleCount(result: RunResult, rule: string): number {
  return findingsFor(result, rule).length;
}

export function partFor(result: RunResult, rule: string): number {
  const gate = result.gates.find((entry) => entry.id === 'slop');
  return gate?.parts.find((part) => part.id === rule)?.count ?? 0;
}
