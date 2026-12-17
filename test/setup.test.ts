import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from '../src/cli/parse.ts';
import { healthScannerAdapters, presetAdapters } from '../src/core/adapters.ts';
import {
  TOOLCHAIN,
  detectEcosystems,
  executeSetup,
  planIsEmpty,
  planNeedsInstaller,
  planSetup,
  plannedCommands,
} from '../src/core/toolchain.ts';
import type { Ecosystem, SetupInput } from '../src/core/toolchain.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { capture, createRepo, removeRepo, runCli } from './helpers.ts';
import { runSetup } from '../src/cli/setup.ts';
import type { CliOptions } from '../src/core/types.ts';

const ADAPTERS = [...presetAdapters(), ...healthScannerAdapters()];
const DECLARED = ADAPTERS.map((adapter) => ({
  id: adapter.id,
  title: adapter.title,
  command: adapter.command ?? '',
  detected: true,
  binaryDriven: adapter.detect.length === 0 || adapter.detect.some((marker) => marker.startsWith('bin:')),
  reason: 'found its config',
}));

function plan(overrides: Partial<SetupInput> = {}): ReturnType<typeof planSetup> {
  return planSetup({
    declared: DECLARED,
    ready: () => false,
    available: () => true,
    detected: [],
    only: null,
    ...overrides,
  });
}

function toolFrom(ecosystem: Ecosystem, adapterId: string, overrides: Partial<SetupInput> = {}) {
  const built = plan({ only: [ecosystem], ...overrides });
  const group = built.groups.find((entry) => entry.ecosystem === ecosystem);
  assert.ok(group, `no group for ${ecosystem}`);
  const tool = group.tools.find((entry) => entry.adapterId === adapterId);
  assert.ok(tool, `no tool ${adapterId} in ${ecosystem}`);
  return tool;
}

test('every recipe names an adapter the presets actually ship', () => {
  const known = new Set(ADAPTERS.map((adapter) => adapter.id));
  for (const recipe of TOOLCHAIN) {
    assert.ok(known.has(recipe.adapterId), `${recipe.adapterId} is not a preset adapter`);
  }
});

test('a recipe is an argv array, never a shell string', () => {
  for (const recipe of TOOLCHAIN) {
    for (const argv of [recipe.argv, recipe.fallback, recipe.probe]) {
      for (const token of argv) {
        assert.ok(token.length > 0, `${recipe.adapterId} holds an empty token`);
        assert.doesNotMatch(token, /\s|;|\||&&/, `${recipe.adapterId} holds a shell string: ${token}`);
      }
    }
  }
});

test('a ready tool is never planned for install', () => {
  const built = plan({ ready: () => true, only: ['node'] });
  const node = built.groups.find((group) => group.ecosystem === 'node');
  assert.ok(node);
  for (const tool of node.tools) {
    assert.equal(tool.state, 'ready', tool.adapterId);
    assert.equal(tool.argv.length, 0, tool.adapterId);
  }
  assert.equal(planIsEmpty(built), true);
});

test('only the ecosystems that were asked for are planned', () => {
  const built = plan({ only: ['python'] });
  assert.deepEqual(built.groups.map((group) => group.ecosystem), ['python']);
});

test('a declared adapter with no recipe is not invented into the plan', () => {
  const built = plan({
    declared: [
      {
        id: 'specular-findings',
        title: 'Specular findings',
        command: '',
        detected: true,
        binaryDriven: false,
        reason: 'found its artifact',
      },
      { id: 'chaos-faults', title: 'Chaos faults', command: 'node', detected: true, binaryDriven: true, reason: 'found its config' },
    ],
    only: null,
  });
  assert.equal(built.groups.length, 0);
});

test('a linter is not installed into a project that has no config for it', () => {
  const built = plan({
    declared: [
      {
        id: 'eslint',
        title: 'ESLint',
        command: 'eslint',
        detected: false,
        binaryDriven: false,
        reason: 'no marker matched: file:eslint.config.*',
      },
    ],
    only: ['node'],
  });
  const eslint = built.groups[0]?.tools[0];
  assert.equal(eslint?.state, 'not-detected');
  assert.match(eslint?.note ?? '', /no marker matched/);
  assert.deepEqual(plannedCommands(built), []);
  assert.equal(planIsEmpty(built), true);
});

test('a standalone scanner is installed even though its binary is what detection looks for', () => {
  const built = plan({
    declared: [
      { id: 'semgrep', title: 'Semgrep', command: 'semgrep', detected: false, binaryDriven: true, reason: 'missing' },
    ],
    only: ['python'],
  });
  assert.equal(built.groups[0]?.tools[0]?.state, 'installable');
});

test('a tool whose installer is absent is blocked rather than planned', () => {
  const tool = toolFrom('node', 'eslint', { available: () => false });
  assert.equal(tool.state, 'needs-installer');
  assert.match(tool.note, /npm is not on PATH/);
  assert.equal(tool.argv.length, 0);
});

test('the fallback installer is used when the first one is absent', () => {
  const tool = toolFrom('python', 'semgrep', { available: (binary) => binary === 'python3' });
  assert.equal(tool.state, 'installable');
  assert.equal(tool.argv[0], 'python3');
});

test('a tool that ships with its toolchain is an instruction, not an install', () => {
  const shellcheck = toolFrom('shell', 'shellcheck', { available: () => true });
  assert.equal(shellcheck.state, 'instructions');
  assert.match(shellcheck.note, /shellcheck/);
  const vet = toolFrom('go', 'go-vet', { available: () => true });
  assert.equal(vet.state, 'instructions');
});

test('the same package behind two adapters is installed once', () => {
  const built = plan({ only: ['python'] });
  const installable = plannedCommands(built).filter((command) => command.argv.join(' ').endsWith('desloppify'));
  assert.equal(installable.length, 1);
  const desloppify = built.groups[0]?.tools.filter((tool) => tool.adapterId.startsWith('desloppify')) ?? [];
  assert.equal(desloppify.length, 2);
});

test('executing the plan stops at the first failure', () => {
  const seen: string[] = [];
  const outcomes = executeSetup(plan({ only: ['node'] }), (argv) => {
    seen.push(argv.join(' '));
    return { ok: seen.length < 2, output: 'boom' };
  });
  assert.equal(outcomes.length, 2);
  assert.equal(outcomes[1]?.ok, false);
  assert.equal(seen.length, 2);
});

test('a plan with only blocked tools asks for the installer instead of running', () => {
  const built = plan({ available: () => false, only: ['node'] });
  const blocked = planNeedsInstaller(built).map((tool) => tool.adapterId);
  assert.deepEqual(blocked, ['eslint', 'biome', 'tsc']);
  assert.deepEqual(plannedCommands(built), []);
});

test('the project markers decide which ecosystems were detected', () => {
  assert.deepEqual(detectEcosystems(['package.json']), ['node']);
  assert.deepEqual(detectEcosystems(['tsconfig.build.json', 'tsconfig.json']), ['node']);
  assert.deepEqual(detectEcosystems(['go.mod', 'Cargo.toml', 'scripts/deploy.sh']), ['go', 'rust', 'shell']);
  assert.deepEqual(detectEcosystems(['README.md']), []);
});

test('setup parses with its ecosystems and the yes flag', () => {
  const { options, error } = parseArgs(['setup', '--ecosystems', 'node,python', '--yes']);
  assert.equal(error, undefined);
  assert.equal(options.command, 'setup');
  assert.deepEqual(options.ecosystems, ['node', 'python']);
  assert.equal(options.yes, true);
});

test('an unknown ecosystem is a usage error that lists the known ones', () => {
  const { error } = parseArgs(['setup', '--ecosystems', 'cobol']);
  assert.ok(error !== undefined);
  assert.match(error, /node, python, go, rust, shell/);
  assert.match(error, /cobol/);
});

test('--yes without --ecosystems is refused, because the user has to pick', () => {
  const { error } = parseArgs(['setup', '--yes']);
  assert.ok(error !== undefined);
  assert.match(error, /--yes needs --ecosystems/);
});

test('setup on a real project prints the plan and installs nothing', async () => {
  const root = createRepo({ 'package.json': '{"name":"demo"}\n' });
  try {
    const { code, stdout } = await runCli(['setup', root, '--no-color']);
    assert.equal(code, 0);
    assert.match(stdout, /setup/);
    assert.match(stdout, /node/);
    assert.match(stdout, /nothing was installed/);
    assert.match(stdout, /slopbuster setup --ecosystems node --yes/);
  } finally {
    removeRepo(root);
  }
});

test('setup with ecosystems and no --yes is a dry run', async () => {
  const root = createRepo({ 'package.json': '{"name":"demo"}\n', 'eslint.config.mjs': 'export default [];\n' });
  try {
    const { code, stdout } = await runCli(['setup', root, '--ecosystems', 'node', '--no-color']);
    assert.equal(code, 0);
    assert.match(stdout, /dry run/);
    assert.match(stdout, /add --yes/);
  } finally {
    removeRepo(root);
  }
});

function setupOptions(root: string): CliOptions {
  const { options, error } = parseArgs(['setup', root, '--ecosystems', 'node', '--yes', '--no-color']);
  assert.equal(error, undefined);
  return options;
}

function stubBinary(root: string, name: string): void {
  const directory = join(root, 'node_modules', '.bin');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, name), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
}

test('the installer runs and the proof reports what it left on disk', async () => {
  const root = createRepo({ 'package.json': '{"name":"demo"}\n', 'eslint.config.mjs': 'export default [];\n' });
  try {
    const seen: string[] = [];
    const { result, stdout } = await capture(() =>
      runSetup(setupOptions(root), {
        exec: (argv) => {
          seen.push(argv.join(' '));
          stubBinary(root, 'eslint');
          return { ok: true, output: 'added 1 package' };
        },
      }),
    );
    assert.equal(result, 0);
    assert.equal(seen.length, 1, 'only the adapter whose config exists is installed');
    assert.match(seen[0] ?? '', /npm install/);
    assert.match(stdout, /ran\s+npm install/);
    assert.match(stdout, /ready\s+eslint/);
    assert.doesNotMatch(stdout, /missing/);
  } finally {
    removeRepo(root);
  }
});

test('an installer that fails exits 3 and names the adapter', async () => {
  const root = createRepo({ 'package.json': '{"name":"demo"}\n', 'eslint.config.mjs': 'export default [];\n' });
  try {
    const { result, stdout, stderr } = await capture(() =>
      runSetup(setupOptions(root), {
        exec: () => ({ ok: false, output: 'npm ERR! 404 not found' }),
      }),
    );
    assert.equal(result, 3);
    assert.match(stdout, /failed/);
    assert.match(stderr, /eslint could not be installed/);
  } finally {
    removeRepo(root);
  }
});

test('an installer that exits clean but leaves no binary is reported missing, not ready', async () => {
  const root = createRepo({ 'package.json': '{"name":"demo"}\n', 'eslint.config.mjs': 'export default [];\n' });
  try {
    const { result, stdout, stderr } = await capture(() =>
      runSetup(setupOptions(root), { exec: () => ({ ok: true, output: 'pretend success' }) }),
    );
    assert.equal(result, 3);
    assert.match(stdout, /missing/);
    assert.match(stderr, /eslint could not be installed/);
  } finally {
    removeRepo(root);
  }
});

test('nothing is executed when the adapter is already ready', async () => {
  const root = createRepo({ 'package.json': '{"name":"demo"}\n', 'eslint.config.mjs': 'export default [];\n' });
  stubBinary(root, 'eslint');
  try {
    let called = 0;
    const { result, stdout } = await capture(() =>
      runSetup(setupOptions(root), {
        exec: () => {
          called += 1;
          return { ok: true, output: 'should not run' };
        },
      }),
    );
    assert.equal(result, 0);
    assert.equal(called, 0);
    assert.match(stdout, /nothing to install/);
  } finally {
    removeRepo(root);
  }
});

test('the proof sees a binary installed by the run, through a cache that was stale', async () => {
  const root = createRepo({ 'package.json': '{"name":"demo"}\n', 'eslint.config.mjs': 'export default [];\n' });
  try {
    const { result } = await capture(() =>
      runSetup(setupOptions(root), {
        exec: () => {
          stubBinary(root, 'eslint');
          return { ok: true, output: 'ok' };
        },
      }),
    );
    assert.equal(result, 0, 'a cached negative lookup must not survive the install');
  } finally {
    removeRepo(root);
  }
});
