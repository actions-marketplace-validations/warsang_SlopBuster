import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commandExists } from '../core/exec.ts';
import { Matcher } from '../core/glob.ts';
import { CONFIG_FILENAME } from '../core/literals.ts';
import { parseOutput } from '../core/parsers.ts';
import type {
  AdapterSpec,
  Gate,
  GateConfig,
  GateOutcome,
  ResolvedConfig,
  RunContext,
  SourceFile,
} from '../core/types.ts';

export interface DetectionResult {
  readonly detected: boolean;
  readonly reason: string;
}

const ARTIFACT_MARKER = 'artifact:';

export function isArtifactAdapter(adapter: AdapterSpec): boolean {
  return adapter.source === 'artifact' || adapter.artifact !== undefined;
}

function artifactPathOf(adapter: AdapterSpec, override: GateConfig | undefined): string {
  return `${override?.root === undefined ? '' : `${override.root}/`}${adapter.artifact ?? ''}`;
}

export function detectAdapter(
  root: string,
  files: readonly SourceFile[],
  adapter: AdapterSpec,
): DetectionResult {
  if (isArtifactAdapter(adapter)) {
    const path = adapter.artifact ?? '';
    if (path === '') {
      return { detected: false, reason: 'this adapter has source: artifact but no artifact path' };
    }
    return existsSync(join(root, path))
      ? { detected: true, reason: `found ${path}` }
      : { detected: false, reason: `no artifact at ${path}` };
  }
  if (adapter.detect.length === 0) {
    const command = adapter.command ?? '';
    return command !== '' && commandExists(root, command)
      ? { detected: true, reason: 'command available' }
      : { detected: false, reason: `command not available: ${command}` };
  }
  for (const entry of adapter.detect) {
    if (entry.startsWith(ARTIFACT_MARKER)) {
      const path = entry.slice(ARTIFACT_MARKER.length);
      if (existsSync(join(root, path))) return { detected: true, reason: `found ${path}` };
      continue;
    }
    if (entry.startsWith('file:')) {
      const matcher = new Matcher([entry.slice(5)]);
      const hit = files.find((file) => matcher.matchWithAncestors(file.path));
      if (hit !== undefined) return { detected: true, reason: `found ${hit.path}` };
      continue;
    }
    const binary = entry.startsWith('bin:') ? entry.slice(4) : entry;
    if (commandExists(root, binary)) return { detected: true, reason: `found ${binary}` };
  }
  return { detected: false, reason: `no marker matched: ${adapter.detect.join(', ')}` };
}

function resolveEnabled(adapter: AdapterSpec, override: GateConfig | undefined): boolean {
  if (override?.enabled === undefined) return adapter.enabled;
  if (override.enabled === 'auto') return adapter.enabled;
  return override.enabled;
}

interface GateRunArgs {
  readonly adapter: AdapterSpec;
  readonly override: GateConfig | undefined;
  readonly ctx: RunContext;
}

function skipped(reason: string): GateOutcome {
  return { status: 'skip', score: 1, note: reason, metrics: {} };
}

function gateError(id: string, message: string, hint: string): GateOutcome {
  return {
    status: 'error',
    score: 0,
    findings: [{ rule: `adapter:${id}`, severity: 'error', message, hint }],
    metrics: {},
  };
}

function runArtifactGate({ adapter, override, ctx }: GateRunArgs): GateOutcome {
  const relativePath = artifactPathOf(adapter, override);
  let content: string;
  try {
    content = readFileSync(join(ctx.root, relativePath), 'utf8');
  } catch (error) {
    return gateError(
      adapter.id,
      `${adapter.title} artifact at ${relativePath} is not readable: ${(error as Error).message}`,
      'regenerate the artifact, or remove the adapter from the config',
    );
  }
  const parsed = parseOutput({
    adapterId: adapter.id,
    mode: adapter.parse,
    stdout: content,
    stderr: '',
    status: 0,
    pattern: adapter.pattern,
    minScore: adapter.minScore ?? ctx.config.minScore,
    rel: ctx.rel,
  });
  return {
    status: parsed.passed ? 'pass' : 'fail',
    score: parsed.passed ? 1 : 0,
    findings: parsed.findings,
    metrics: parsed.metrics,
    note: parsed.note ?? adapter.note,
  };
}

function runCommandGate({ adapter, override, ctx }: GateRunArgs): GateOutcome {
  const command = override?.command ?? adapter.command;
  if (command === undefined || command === '') {
    return skipped('this adapter has no command and no artifact path');
  }
  const args = override?.args ?? adapter.args ?? [];
  const cwd = override?.root === undefined ? ctx.root : `${ctx.root}/${override.root}`;
  const timeoutMs = override?.timeoutMs ?? adapter.timeoutMs;
  const result = ctx.exec({ command, args, cwd, timeoutMs });
  if (result.missing) return skipped(`command not available: ${command}`);
  if (result.timedOut) {
    return {
      ...gateError(
        adapter.id,
        `${adapter.title} did not finish inside its timeout`,
        `raise the timeout in ${CONFIG_FILENAME}, or find out why the tool hangs`,
      ),
      note: `timed out after ${timeoutMs}ms`,
      metrics: { durationMs: result.durationMs },
    };
  }
  const parsed = parseOutput({
    adapterId: adapter.id,
    mode: adapter.parse,
    stdout: result.stdout,
    stderr: result.stderr,
    status: result.status,
    pattern: adapter.pattern,
    minScore: adapter.minScore ?? ctx.config.minScore,
    rel: ctx.rel,
  });
  return {
    status: parsed.passed ? 'pass' : 'fail',
    score: parsed.passed ? 1 : 0,
    findings: parsed.findings,
    metrics: { ...parsed.metrics, durationMs: result.durationMs },
    note: parsed.note ?? adapter.note,
  };
}

export function createAdapterGate(config: {
  readonly adapter: AdapterSpec;
  readonly override: GateConfig | undefined;
}): Gate {
  const { adapter, override } = config;
  return {
    id: adapter.id,
    title: adapter.title,
    kind: 'adapter',
    weight: override?.weight ?? adapter.weight,
    blocking: override?.blocking ?? adapter.blocking,
    enabled: resolveEnabled(adapter, override),
    note: override?.note ?? adapter.note,
    run: (ctx) => {
      const detection = detectAdapter(ctx.root, ctx.files, adapter);
      if (!detection.detected) return skipped(detection.reason);
      const args: GateRunArgs = { adapter, override, ctx };
      return isArtifactAdapter(adapter) ? runArtifactGate(args) : runCommandGate(args);
    },
  };
}

export interface AdapterReadiness {
  readonly state: 'ready' | 'marker' | 'skipped';
  readonly reason: string;
}

export function adapterReadiness(
  root: string,
  files: readonly SourceFile[],
  config: ResolvedConfig,
): Map<string, AdapterReadiness> {
  const readiness = new Map<string, AdapterReadiness>();
  for (const adapter of config.adapters) {
    const detection = detectAdapter(root, files, adapter);
    const hasCommand =
      adapter.source === 'artifact' ||
      adapter.artifact !== undefined ||
      adapter.command === undefined ||
      commandExists(root, adapter.command);
    const reason =
      detection.detected && !hasCommand
        ? `${detection.reason}, but ${String(adapter.command)} is not installed: this gate would skip`
        : detection.reason;
    readiness.set(adapter.id, {
      state: !detection.detected ? 'skipped' : hasCommand ? 'ready' : 'marker',
      reason,
    });
  }
  return readiness;
}
