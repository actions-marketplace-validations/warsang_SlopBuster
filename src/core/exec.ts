import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import process from 'node:process';
import type { ExecRequest, ExecResult } from './types.ts';
import { DEPENDENCY_DIRECTORY } from './literals.ts';

const binCache = new Map<string, string | null>();

function executableExtensions(): readonly string[] {
  if (process.platform !== 'win32') return [''];
  const fromEnv = process.env.PATHEXT;
  const base = fromEnv === undefined ? '.COM;.EXE;.BAT;.CMD' : fromEnv;
  return base.split(';').filter((item) => item !== '');
}

export function resetBinCache(): void {
  binCache.clear();
}

export function resolveBin(root: string, command: string): string | null {
  if (isAbsolute(command)) return existsSync(command) ? command : null;
  if (command.includes('/') || command.includes('\\')) {
    const candidate = isAbsolute(command) ? command : join(root, command);
    return existsSync(candidate) ? candidate : null;
  }
  const localNames =
    process.platform === 'win32'
      ? [`${command}.cmd`, `${command}.exe`, `${command}.bat`, command]
      : [command];
  for (const name of localNames) {
    const candidate = join(root, DEPENDENCY_DIRECTORY, '.bin', name);
    if (existsSync(candidate)) return candidate;
  }
  const cached = binCache.get(command);
  if (cached !== undefined) return cached;
  const extensions = executableExtensions();
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (directory === '') continue;
    for (const extension of extensions) {
      const candidate = join(directory, `${command}${extension.toLowerCase()}`);
      if (existsSync(candidate)) {
        binCache.set(command, candidate);
        return candidate;
      }
    }
  }
  binCache.set(command, null);
  return null;
}

function quoteForShell(value: string): string {
  return /[\s"&|<>^]/.test(value) ? `"${value.replaceAll('"', '\\"')}"` : value;
}

export function runExec(request: ExecRequest, defaultRoot: string): ExecResult {
  const root = request.cwd ?? defaultRoot;
  const resolved = resolveBin(root, request.command);
  if (resolved === null) {
    return {
      ok: false,
      status: null,
      stdout: '',
      stderr: `command not found: ${request.command}`,
      durationMs: 0,
      missing: true,
      timedOut: false,
    };
  }
  const timeout = request.timeoutMs ?? 600_000;
  const env = { ...process.env, ...(request.env ?? {}), NO_COLOR: '1', FORCE_COLOR: '0' };
  const needsShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(resolved);
  const started = performance.now();
  const result = needsShell
    ? spawnSync([quoteForShell(resolved), ...request.args.map(quoteForShell)].join(' '), {
        cwd: root,
        encoding: 'utf8',
        timeout,
        shell: true,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
      })
    : spawnSync(resolved, request.args, {
        cwd: root,
        encoding: 'utf8',
        timeout,
        shell: false,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
      });
  const durationMs = Math.round(performance.now() - started);
  const errorCode = result.error === undefined ? undefined : (result.error as { code?: string }).code;
  const timedOut = errorCode === 'ETIMEDOUT';
  const vanished = errorCode === 'ENOENT' || errorCode === 'EACCES' || errorCode === 'ENOEXEC';
  return {
    ok: result.status === 0,
    status: result.status,
    stdout: typeof result.stdout === 'string' ? result.stdout : '',
    stderr: typeof result.stderr === 'string' ? result.stderr : '',
    durationMs,
    missing: vanished,
    timedOut,
  };
}

export function commandExists(root: string, command: string): boolean {
  return resolveBin(root, command) !== null;
}
