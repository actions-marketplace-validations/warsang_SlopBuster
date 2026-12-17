import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { main } from '../src/cli/main.ts';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runEngine } from '../src/core/engine.ts';
import { resolveConfig, validateUserConfig } from '../src/core/config.ts';
import type { Baseline, Finding, RunResult, UserConfig } from '../src/core/types.ts';

export interface Captured {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface CapturedRun<T> {
  readonly result: T;
  readonly stdout: string;
  readonly stderr: string;
}

export async function capture<T>(action: () => Promise<T>): Promise<CapturedRun<T>> {
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  const originalOut = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  const captureOut = (chunk: string | Uint8Array): boolean => {
    stdoutChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    return true;
  };
  const captureErr = (chunk: string | Uint8Array): boolean => {
    stderrChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    return true;
  };
  process.stdout.write = captureOut as typeof process.stdout.write;
  process.stderr.write = captureErr as typeof process.stderr.write;
  try {
    const result = await action();
    return { result, stdout: stdoutChunks.join(''), stderr: stderrChunks.join('') };
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
}

export async function runCli(argv: readonly string[]): Promise<Captured> {
  const captured = await capture(() => main(argv));
  return { code: captured.result, stdout: captured.stdout, stderr: captured.stderr };
}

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
