import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { delimiter, join } from 'node:path';
import { parseArgs } from '../src/cli/parse.ts';
import { resetBinCache } from '../src/core/exec.ts';
import { createRepo, removeRepo, runCli as run } from './helpers.ts';
import { loadUserConfig, resolveConfig } from '../src/core/config.ts';

test('the default command is check with text output', () => {
  const { options } = parseArgs([]);
  assert.equal(options.command, 'check');
  assert.equal(options.format, 'text');
});

test('sweep is a command of its own, not a target of check', () => {
  const { options } = parseArgs(['sweep']);
  assert.equal(options.command, 'sweep');
  assert.deepEqual(options.targets, []);
});

test('a command followed by a path is parsed separately', () => {
  const { options } = parseArgs(['check', 'packages/core']);
  assert.equal(options.command, 'check');
  assert.deepEqual(options.targets, ['packages/core']);
});

test('the equals form of an option is accepted', () => {
  const { options } = parseArgs(['check', '--format=json', '--min-score=85']);
  assert.equal(options.format, 'json');
  assert.equal(options.minScore, 85);
});

test('a comma separated list of gate ids is split', () => {
  const { options } = parseArgs(['check', '--gates=slop,eslint']);
  assert.deepEqual(options.gates, ['slop', 'eslint']);
});

test('an unknown option is a usage error', () => {
  const parsed = parseArgs(['check', '--nope']);
  assert.match(parsed.error ?? '', /unknown option --nope/);
});

test('an out of range score is a usage error', () => {
  const parsed = parseArgs(['check', '--min-score=140']);
  assert.match(parsed.error ?? '', /between 0 and 100/);
});

test('an unknown format is a usage error', () => {
  const parsed = parseArgs(['check', '--format=xml']);
  assert.match(parsed.error ?? '', /--format must be one of/);
});

test('help exits zero and prints the exit codes', async () => {
  const result = await run(['help']);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /Exit codes/);
});

test('version exits zero and prints a semver', async () => {
  const result = await run(['version']);
  assert.equal(result.code, 0);
  assert.match(result.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('an unknown command is a usage error', async () => {
  const result = await run(['frobnicate']);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /unknown command frobnicate/);
});

test('check on a clean repository exits zero', async () => {
  const root = createRepo({
    'src/a.ts': 'export function add(a: number, b: number): number {\n  return a + b;\n}\n',
    'test/a.test.ts':
      "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('add', () => {\n  assert.equal(1 + 1, 2);\n});\n",
  });
  try {
    const result = await run(['check', root, '--no-color', '--no-adapters']);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /Verdict {2}PASS/);
  } finally {
    removeRepo(root);
  }
});

test('check on a repository with a suppression exits one', async () => {
  const root = createRepo({ 'src/a.ts': '// eslint-disable-next-line no-console\nexport const a = 1;\n' });
  try {
    const result = await run(['check', root, '--no-color', '--no-adapters']);
    assert.equal(result.code, 1);
    assert.match(result.stdout, /SB301/);
  } finally {
    removeRepo(root);
  }
});

test('check with json format emits a parseable report', async () => {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    const result = await run(['check', root, '--format=json', '--no-adapters']);
    const payload = JSON.parse(result.stdout) as { verdict: string; score: number; gates: unknown[] };
    assert.equal(typeof payload.score, 'number');
    assert.equal(Array.isArray(payload.gates), true);
  } finally {
    removeRepo(root);
  }
});

test('check with sarif format emits a valid sarif envelope', async () => {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    const result = await run(['check', root, '--format=sarif', '--no-adapters']);
    const payload = JSON.parse(result.stdout) as { version: string; runs: unknown[] };
    assert.equal(payload.version, '2.1.0');
    assert.equal(payload.runs.length, 1);
  } finally {
    removeRepo(root);
  }
});

test('init scaffolds the config, the workflow and the agent snippet', async () => {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    const result = await run(['init', root]);
    assert.equal(result.code, 0);
    assert.equal(existsSync(join(root, 'slopbuster.config.json')), true);
    assert.equal(existsSync(join(root, '.github', 'workflows', 'slopbuster.yml')), true);
    assert.equal(existsSync(join(root, 'AGENTS.md')), true);
    const config = JSON.parse(readFileSync(join(root, 'slopbuster.config.json'), 'utf8')) as { minScore: number };
    assert.equal(config.minScore, 90);
  } finally {
    removeRepo(root);
  }
});

test('the config init writes is one the loader accepts', async () => {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    assert.equal((await run(['init', root])).code, 0);
    const loaded = loadUserConfig(null, root);
    const resolved = resolveConfig(loaded.config, root, {});
    const artifactAdapters = resolved.adapters.filter((adapter) => adapter.source === 'artifact');
    assert.ok(artifactAdapters.length > 0, 'the scaffold should keep its artifact-source adapter');
    for (const adapter of artifactAdapters) {
      assert.equal(typeof adapter.artifact, 'string', `${adapter.id} needs its artifact path`);
    }
  } finally {
    removeRepo(root);
  }
});

test('baseline records the state so the next check passes', async () => {
  const root = createRepo({ 'src/a.ts': '// eslint-disable-next-line no-console\nexport const a = 1;\n' });
  try {
    const before = await run(['check', root, '--no-color', '--no-adapters']);
    assert.equal(before.code, 1);
    const recorded = await run(['baseline', root, '--no-color', '--no-adapters']);
    assert.equal(recorded.code, 0);
    assert.equal(existsSync(join(root, 'slopbuster.baseline.json')), true);
    const after = await run(['check', root, '--no-color', '--no-adapters']);
    assert.equal(after.code, 0);
    assert.match(after.stdout, /already in the ledger/);
  } finally {
    removeRepo(root);
  }
});

test('a ledger entry that no longer matches is pruned', async () => {
  const root = createRepo({ 'src/a.ts': '// eslint-disable-next-line no-console\nexport const a = 1;\n' });
  try {
    await run(['baseline', root, '--no-color', '--no-adapters']);
    const pruned = await run(['baseline', root, '--prune', '--no-color', '--no-adapters']);
    assert.equal(pruned.code, 0);
    assert.match(pruned.stdout, /pruned 0 stale ledger entries/);
  } finally {
    removeRepo(root);
  }
});

test('explain prints the rule rationale', async () => {
  const result = await run(['explain', 'SB301']);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /suppression-comment/);
  assert.match(result.stdout, /Why it exists/);
});

test('explain without an argument is a usage error', async () => {
  const result = await run(['explain']);
  assert.equal(result.code, 2);
});

test('rules lists every built-in rule', async () => {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    const result = await run(['rules', root, '--no-color']);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /SB101/);
    assert.match(result.stdout, /24 rules/);
  } finally {
    removeRepo(root);
  }
});

test('brief writes a fix brief an agent can read', async () => {
  const root = createRepo({ 'src/a.ts': '// eslint-disable-next-line no-console\nexport const a = 1;\n' });
  try {
    const result = await run(['brief', root, '--no-adapters']);
    assert.equal(result.code, 1);
    const brief = readFileSync(join(root, '.slopbuster', 'brief.md'), 'utf8');
    assert.match(brief, /Rules of engagement/);
    assert.match(brief, /SB301/);
  } finally {
    removeRepo(root);
  }
});

test('doctor reports the adapter state and the file count', async () => {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    const result = await run(['doctor', root, '--no-color']);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /adapters/);
    assert.match(result.stdout, /files {2}\d+ in scope/);
  } finally {
    removeRepo(root);
  }
});

test('merge-gate reads its positional as a pull request, never as a path', async () => {
  const root = createRepo({
    'slopbuster.config.json': JSON.stringify({ requiredChecks: ['test'], adapters: [] }),
    'notes.txt': 'x\n',
  });
  const bin = createRepo({});
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/sh
echo '{"number":2,"title":"a change","state":"OPEN","url":"https://example.test/2","mergeable":"MERGEABLE","statusCheckRollup":[{"name":"test","status":"COMPLETED","conclusion":"SUCCESS"}]}'
`,
    { mode: 0o755 },
  );
  const originalPath = process.env.PATH;
  const originalCwd = process.cwd();
  process.env.PATH = `${bin}${delimiter}${originalPath ?? ''}`;
  resetBinCache();
  try {
    process.chdir(root);
    const { code, stdout } = await run(['merge-gate', '2']);
    assert.equal(code, 0, stdout);
    assert.match(stdout, /every required check is green/);
    assert.match(stdout, /PR #2/);
  } finally {
    process.chdir(originalCwd);
    process.env.PATH = originalPath;
    resetBinCache();
    removeRepo(root);
    removeRepo(bin);
  }
});

test('the assurance summary counts a lane whose evidence vanished as stale, and names the file', async () => {
  const root = createRepo({
    'src/a.ts': 'export const a = 1;\n',
    'slopbuster.config.json': JSON.stringify({
      version: 1,
      assurance: {
        fuzz: { evidence: ['test/gone.test.ts'] },
        mutation: { waived: 'The suite is not measured against injected faults in this repository yet.' },
        properties: { waived: 'No law is stated over a closed domain in this repository at the moment.' },
        model: { waived: 'The tool holds no durable state, so there is no lifecycle to model here at all.' },
        dst: { waived: 'One run is a single synchronous pass with no scheduler and no network to explore.' },
        chaos: { waived: 'No dependency is assumed present at run time, so nothing can vanish under it.' },
        inventory: { waived: 'Every concept the tool claims is paired with a check in the same module today.' },
      },
    }),
  });
  try {
    const run = await assuranceRun(root);
    assert.equal(run.code, 1, 'a lane whose evidence is gone must still fail the run');
    assert.match(run.stdout, /stale +fuzz +test\/gone\.test\.ts/);
    assert.match(run.stdout, /0 with evidence, 1 stale/);
    assert.match(run.stderr, /test\/gone\.test\.ts/);
  } finally {
    removeRepo(root);
  }
});

async function assuranceRun(root: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return run(['assurance', '--no-color', root]);
}
