import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  parseUpstreamManifest,
  readUpstreamManifest,
  sha256Of,
  verifyUpstreams,
} from '../src/core/upstreams.ts';
import { ConfigError } from '../src/core/errors.ts';

const COMMIT = 'a'.repeat(40);

function repoOf(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'slopbuster-upstream-'));
  for (const [path, content] of Object.entries(files)) {
    const absolute = join(root, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content, 'utf8');
  }
  return root;
}

function manifestWith(files: readonly { readonly path: string; readonly content: string }[]) {
  return {
    version: 1,
    upstreams: [
      {
        id: 'demo',
        repo: 'https://example.invalid/demo',
        commit: COMMIT,
        version: '1.0.0',
        license: 'MIT',
        consumed: 'artifact-format',
        use: 'tests',
        wiredTo: [{ file: 'src/use.ts', mustContain: 'demo' }],
        files: files.map((file) => ({ path: file.path, sha256: sha256Of(file.content) })),
      },
    ],
  };
}

test('a manifest with a full commit sha and a known consumed kind parses', () => {
  const parsed = parseUpstreamManifest(manifestWith([{ path: 'vendor/demo/a.md', content: 'hi' }]));
  assert.equal(parsed.upstreams.length, 1);
  assert.equal(parsed.upstreams[0]?.license, 'MIT');
});

test('a short sha is rejected because it stops being a pin once someone pushes', () => {
  const manifest = manifestWith([{ path: 'vendor/demo/a.md', content: 'hi' }]);
  const broken = {
    ...manifest,
    upstreams: [{ ...manifest.upstreams[0], commit: 'abc123' }],
  };
  assert.throws(() => parseUpstreamManifest(broken), ConfigError);
});

test('an unknown consumed kind is rejected rather than silently accepted', () => {
  const manifest = manifestWith([{ path: 'vendor/demo/a.md', content: 'hi' }]);
  const broken = { ...manifest, upstreams: [{ ...manifest.upstreams[0], consumed: 'vibes' }] };
  assert.throws(() => parseUpstreamManifest(broken), /consumed must be one of/);
});

test('two upstreams may not share an id', () => {
  const manifest = manifestWith([{ path: 'vendor/demo/a.md', content: 'hi' }]);
  const entry = manifest.upstreams[0];
  assert.throws(
    () => parseUpstreamManifest({ version: 1, upstreams: [entry, entry] }),
    /duplicate upstream id/,
  );
});

test('a matching file and a matching wiring report no drift', () => {
  const root = repoOf({
    'vendor/demo/a.md': 'hi',
    'src/use.ts': 'export const demo = 1;',
  });
  try {
    const man = manifestWith([{ path: 'vendor/demo/a.md', content: 'hi' }]);
    const result = verifyUpstreams(root, parseUpstreamManifest(man));
    assert.deepEqual(result.drift, []);
    assert.equal(result.checked, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('an edited vendored file is reported as modified with both hashes', () => {
  const root = repoOf({ 'vendor/demo/a.md': 'edited', 'src/use.ts': 'demo' });
  try {
    const result = verifyUpstreams(
      root,
      parseUpstreamManifest(manifestWith([{ path: 'vendor/demo/a.md', content: 'hi' }])),
    );
    assert.equal(result.drift.length, 1);
    assert.equal(result.drift[0]?.kind, 'modified');
    assert.match(result.drift[0]?.message ?? '', /no longer matches upstream/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a file under a vendored directory that the manifest omits is unlisted', () => {
  const root = repoOf({
    'vendor/demo/a.md': 'hi',
    'vendor/demo/smuggled.md': 'not declared',
    'src/use.ts': 'demo',
  });
  try {
    const result = verifyUpstreams(
      root,
      parseUpstreamManifest(manifestWith([{ path: 'vendor/demo/a.md', content: 'hi' }])),
    );
    assert.equal(result.drift.length, 1);
    assert.equal(result.drift[0]?.kind, 'unlisted');
    assert.equal(result.drift[0]?.path, 'vendor/demo/smuggled.md');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a wiring entry nobody satisfies is reported so vendoring cannot be dead weight', () => {
  const root = repoOf({ 'vendor/demo/a.md': 'hi', 'src/use.ts': 'export const other = 1;' });
  try {
    const result = verifyUpstreams(
      root,
      parseUpstreamManifest(manifestWith([{ path: 'vendor/demo/a.md', content: 'hi' }])),
    );
    assert.equal(result.drift.length, 1);
    assert.equal(result.drift[0]?.kind, 'unwired');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a missing manifest is a config error with a usable hint', () => {
  const root = repoOf({ 'src/a.ts': '' });
  try {
    assert.throws(() => readUpstreamManifest(root), ConfigError);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the real manifest in this repository parses and verifies clean', () => {
  const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const manifest = readUpstreamManifest(root);
  assert.ok(manifest.upstreams.length >= 3);
  const result = verifyUpstreams(root, manifest);
  assert.deepEqual(result.drift.map((entry) => `${entry.upstream}:${entry.kind}`), []);
  const digest = createHash('sha256').update('portable').digest('hex');
  assert.equal(sha256Of('portable'), digest);
});
