import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runEngine } from '../src/core/engine.ts';
import { resolveConfig, validateUserConfig } from '../src/core/config.ts';
import type { AdapterSpec, RunResult } from '../src/core/types.ts';
import { createRepo, removeRepo } from './helpers.ts';

const GHOST: AdapterSpec = {
  id: 'ghost',
  title: 'a tool that stops being a tool',
  detect: [],
  command: 'ghost',
  args: [],
  parse: 'exit',
  weight: 2,
  blocking: true,
  enabled: true,
  timeoutMs: 30_000,
};

async function runIn(root: string, adapter: AdapterSpec): Promise<RunResult> {
  const raw = validateUserConfig({ adapters: [adapter] }, '<test>');
  const config = resolveConfig(raw, root.replaceAll('\\', '/'));
  const engine = await runEngine({
    root: config.root,
    config,
    baseline: null,
    gateFilter: null,
    ruleFilter: null,
    noAdapters: false,
    noNative: true,
    strict: false,
    log: () => undefined,
  });
  return engine.result;
}

test('a tool present at detection and unrunnable at use degrades to skip, not to a failed gate', async () => {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    mkdirSync(join(root, 'node_modules', '.bin', 'ghost'), { recursive: true });
    const result = await runIn(root, GHOST);
    const gate = result.gates.find((entry) => entry.id === 'ghost');
    assert.equal(
      gate?.status,
      'skip',
      'a binary that vanished after detection is an absent tool, which skips; failing the gate on it reports the environment as a code defect',
    );
    assert.match(gate?.note ?? '', /not available/);
    assert.equal(result.verdict, 'pass');
  } finally {
    removeRepo(root);
  }
});

test('a tool that never existed is a skip, so the fault is specifically the vanish', async () => {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    const result = await runIn(root, { ...GHOST, id: 'ghost-absent', command: 'definitely-not-installed-xyz' });
    const gate = result.gates.find((entry) => entry.id === 'ghost-absent');
    assert.equal(gate?.status, 'skip');
  } finally {
    removeRepo(root);
  }
});
