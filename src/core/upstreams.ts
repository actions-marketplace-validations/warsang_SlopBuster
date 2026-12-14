import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ConfigError } from './errors.ts';

export const UPSTREAM_DIRECTORY = 'vendor';

export const UPSTREAM_MANIFEST = 'vendor/upstreams.json';

export type ConsumedKind = 'artifact-format' | 'parse-adapter' | 'agent-skill';

const CONSUMED_KINDS: readonly ConsumedKind[] = ['artifact-format', 'parse-adapter', 'agent-skill'];

export interface UpstreamFile {
  readonly path: string;
  readonly sha256: string;
}

export interface UpstreamWiring {
  readonly file: string;
  readonly mustContain: string;
}

export interface Upstream {
  readonly id: string;
  readonly repo: string;
  readonly commit: string;
  readonly version: string;
  readonly license: string;
  readonly consumed: ConsumedKind;
  readonly use: string;
  readonly wiredTo: readonly UpstreamWiring[];
  readonly files: readonly UpstreamFile[];
}

export interface UpstreamManifest {
  readonly version: number;
  readonly upstreams: readonly Upstream[];
}

export type DriftKind = 'modified' | 'missing' | 'unlisted' | 'unwired' | 'malformed';

export interface UpstreamDrift {
  readonly upstream: string;
  readonly path: string;
  readonly kind: DriftKind;
  readonly message: string;
}

export interface UpstreamVerification {
  readonly checked: number;
  readonly drift: readonly UpstreamDrift[];
  readonly upstreams: readonly Upstream[];
}

const COMMIT_PATTERN = /^[0-9a-f]{40}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(record: Record<string, unknown>, key: string, where: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ConfigError(`${where}: ${key} must be a non-empty string`);
  }
  return value;
}

function parseWiring(value: unknown, where: string): readonly UpstreamWiring[] {
  if (!Array.isArray(value)) throw new ConfigError(`${where}: wiredTo must be an array`);
  return value.map((entry, index) => {
    if (!isRecord(entry)) throw new ConfigError(`${where}: wiredTo[${index}] must be an object`);
    return {
      file: text(entry, 'file', `${where}.wiredTo[${index}]`),
      mustContain: text(entry, 'mustContain', `${where}.wiredTo[${index}]`),
    };
  });
}

function parseFiles(value: unknown, where: string): readonly UpstreamFile[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ConfigError(`${where}: files must be a non-empty array`);
  }
  return value.map((entry, index) => {
    if (!isRecord(entry)) throw new ConfigError(`${where}: files[${index}] must be an object`);
    const sha256 = text(entry, 'sha256', `${where}.files[${index}]`);
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      throw new ConfigError(`${where}: files[${index}].sha256 must be 64 lowercase hex characters`);
    }
    return { path: text(entry, 'path', `${where}.files[${index}]`), sha256 };
  });
}

function parseUpstream(value: unknown, index: number): Upstream {
  if (!isRecord(value)) throw new ConfigError(`upstreams[${index}] must be an object`);
  const where = `upstreams[${index}]`;
  const commit = text(value, 'commit', where);
  if (!COMMIT_PATTERN.test(commit)) {
    throw new ConfigError(
      `${where}: commit must be a full 40-character sha`,
      'a short sha or a branch name makes the pin reproducible only until someone pushes',
    );
  }
  const consumed = text(value, 'consumed', where);
  if (!CONSUMED_KINDS.includes(consumed as ConsumedKind)) {
    throw new ConfigError(
      `${where}: consumed must be one of ${CONSUMED_KINDS.join(', ')}, got ${consumed}`,
    );
  }
  return {
    id: text(value, 'id', where),
    repo: text(value, 'repo', where),
    commit,
    version: text(value, 'version', where),
    license: text(value, 'license', where),
    consumed: consumed as ConsumedKind,
    use: text(value, 'use', where),
    wiredTo: parseWiring(value['wiredTo'], where),
    files: parseFiles(value['files'], where),
  };
}

export function parseUpstreamManifest(payload: unknown): UpstreamManifest {
  if (!isRecord(payload)) throw new ConfigError('vendor/upstreams.json must be a JSON object');
  if (payload['version'] !== 1) {
    throw new ConfigError(`vendor/upstreams.json: unsupported version ${String(payload['version'])}`);
  }
  const entries = payload['upstreams'];
  if (!Array.isArray(entries)) throw new ConfigError('vendor/upstreams.json: upstreams must be an array');
  const upstreams = entries.map(parseUpstream);
  const seen = new Set<string>();
  for (const upstream of upstreams) {
    if (seen.has(upstream.id)) {
      throw new ConfigError(`vendor/upstreams.json: duplicate upstream id ${upstream.id}`);
    }
    seen.add(upstream.id);
  }
  return { version: 1, upstreams };
}

export function readUpstreamManifest(root: string): UpstreamManifest {
  const path = join(root, UPSTREAM_MANIFEST);
  if (!existsSync(path)) {
    throw new ConfigError(
      `no ${UPSTREAM_MANIFEST} in this project`,
      'run this from the repository that vendors upstreams, or delete the vendor directory',
    );
  }
  let payload: unknown;
  try {
    payload = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new ConfigError(`${UPSTREAM_MANIFEST} is not valid JSON: ${(error as Error).message}`);
  }
  return parseUpstreamManifest(payload);
}

export function sha256Of(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export function normalizeEol(content: string): string {
  return content.replaceAll('\r\n', '\n');
}

function listVendoredFiles(root: string, id: string): readonly string[] {
  const base = join(root, UPSTREAM_DIRECTORY, id);
  if (!existsSync(base)) return [];
  const found: string[] = [];
  const pending: string[] = [base];
  while (pending.length > 0) {
    const directory = pending.pop();
    if (directory === undefined) break;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) pending.push(full);
      else if (entry.isFile()) found.push(relative(root, full).replaceAll('\\', '/'));
    }
  }
  return found.sort();
}

export function verifyUpstreams(root: string, manifest: UpstreamManifest): UpstreamVerification {
  const drift: UpstreamDrift[] = [];
  let checked = 0;
  for (const upstream of manifest.upstreams) {
    const listed = new Set(upstream.files.map((file) => file.path));
    for (const file of upstream.files) {
      checked += 1;
      const full = join(root, file.path);
      if (!existsSync(full)) {
        drift.push({
          upstream: upstream.id,
          path: file.path,
          kind: 'missing',
          message: 'the manifest lists this file but it is not on disk',
        });
        continue;
      }
      const actual = sha256Of(normalizeEol(readFileSync(full, 'utf8')));
      if (actual !== file.sha256) {
        drift.push({
          upstream: upstream.id,
          path: file.path,
          kind: 'modified',
          message: `the file no longer matches upstream: expected ${file.sha256}, found ${actual}`,
        });
      }
    }
    for (const path of listVendoredFiles(root, upstream.id)) {
      if (listed.has(path)) continue;
      drift.push({
        upstream: upstream.id,
        path,
        kind: 'unlisted',
        message: 'third-party text under a vendored directory must be listed in the manifest',
      });
    }
    for (const wiring of upstream.wiredTo) {
      checked += 1;
      const full = join(root, wiring.file);
      if (!existsSync(full)) {
        drift.push({
          upstream: upstream.id,
          path: wiring.file,
          kind: 'unwired',
          message: 'wiredTo names a file that does not exist',
        });
        continue;
      }
      if (!readFileSync(full, 'utf8').includes(wiring.mustContain)) {
        drift.push({
          upstream: upstream.id,
          path: wiring.file,
          kind: 'unwired',
          message: `wiredTo expects ${JSON.stringify(wiring.mustContain)}, which is not in this file`,
        });
      }
    }
  }
  return { checked, drift, upstreams: manifest.upstreams };
}
