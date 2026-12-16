import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

let cached: string | null = null;

function findManifest(): string | null {
  let directory = dirname(fileURLToPath(import.meta.url));
  for (let step = 0; step < 6; step += 1) {
    const candidate = join(directory, 'package.json');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

export function toolVersion(): string {
  if (cached !== null) return cached;
  try {
    const manifest = findManifest();
    if (manifest === null) return (cached = '0.0.0');
    const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as { version?: string };
    cached = parsed.version ?? '0.0.0';
  } catch {
    cached = '0.0.0';
  }
  return cached;
}
