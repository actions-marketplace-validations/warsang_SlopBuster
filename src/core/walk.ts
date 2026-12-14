import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Language } from './types.ts';
import { Matcher } from './glob.ts';
import { DEPENDENCY_DIRECTORY, GIT_DIRECTORY } from './literals.ts';

export const HARD_SKIP = new Set([GIT_DIRECTORY, DEPENDENCY_DIRECTORY, '.hg', '.svn']);

export const DEFAULT_IGNORE: readonly string[] = [
  `${DEPENDENCY_DIRECTORY}/`,
  'dist/',
  'build/',
  'out/',
  'coverage/',
  '.next/',
  '.nuxt/',
  '.output/',
  '.venv/',
  'venv/',
  '__pycache__/',
  'target/',
  'vendor/',
  'Pods/',
  '.gradle/',
  '.idea/',
  '.vscode/',
  '.cache/',
  '.slopbuster/cache/',
  '*.min.js',
  '*.min.css',
  '*.map',
  '*.lock',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'uv.lock',
  'poetry.lock',
  'Cargo.lock',
  'go.sum',
  '*.png',
  '*.jpg',
  '*.jpeg',
  '*.gif',
  '*.webp',
  '*.ico',
  '*.pdf',
  '*.zip',
  '*.gz',
  '*.woff',
  '*.woff2',
  '*.ttf',
  '*.eot',
  '*.mp4',
  '*.mov',
  '*.wasm',
  '*.node',
  '*.pyc',
  '*.class',
  '*.jar',
];

const LANGUAGE_BY_EXTENSION = new Map<string, Language>([
  ['.ts', 'ts'],
  ['.mts', 'ts'],
  ['.cts', 'ts'],
  ['.tsx', 'ts'],
  ['.js', 'js'],
  ['.mjs', 'js'],
  ['.cjs', 'js'],
  ['.jsx', 'js'],
  ['.py', 'py'],
  ['.pyi', 'py'],
  ['.go', 'go'],
  ['.rs', 'rs'],
  ['.sh', 'sh'],
  ['.bash', 'sh'],
  ['.zsh', 'sh'],
  ['.md', 'md'],
  ['.mdx', 'md'],
  ['.json', 'json'],
  ['.jsonc', 'json'],
]);

export const CODE_LANGUAGES: ReadonlySet<Language> = new Set<Language>(['ts', 'js', 'py', 'go', 'rs', 'sh']);

export function languageOf(path: string): Language {
  const dot = path.lastIndexOf('.');
  if (dot === -1) return 'other';
  return LANGUAGE_BY_EXTENSION.get(path.slice(dot).toLowerCase()) ?? 'other';
}

export interface WalkEntry {
  readonly path: string;
  readonly abs: string;
  readonly bytes: number;
}

export interface WalkOptions {
  readonly root: string;
  readonly ignore?: readonly string[] | undefined;
  readonly maxFiles?: number | undefined;
}

export interface WalkResult {
  readonly entries: readonly WalkEntry[];
  readonly truncated: boolean;
  readonly visited: number;
}

export function walk(options: WalkOptions): WalkResult {
  const ignore = new Matcher(options.ignore ?? DEFAULT_IGNORE);
  const maxFiles = options.maxFiles ?? 200_000;
  const entries: WalkEntry[] = [];
  let visited = 0;
  let truncated = false;

  const visit = (relative: string): void => {
    if (truncated) return;
    let dirents;
    try {
      dirents = readdirSync(relative === '' ? options.root : join(options.root, relative), {
        withFileTypes: true,
      });
    } catch {
      return;
    }
    dirents.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
    for (const dirent of dirents) {
      const childRelative = relative === '' ? dirent.name : `${relative}/${dirent.name}`;
      if (HARD_SKIP.has(dirent.name) && dirent.isDirectory()) continue;
      const isDirectory = dirent.isDirectory();
      if (ignore.matchWithAncestors(childRelative)) continue;
      if (isDirectory) {
        visit(childRelative);
        continue;
      }
      if (!dirent.isFile()) continue;
      visited += 1;
      if (entries.length >= maxFiles) {
        truncated = true;
        return;
      }
      const abs = join(options.root, childRelative);
      let bytes = 0;
      try {
        bytes = statSync(abs).size;
      } catch {
        bytes = 0;
      }
      entries.push({ path: childRelative, abs, bytes });
    }
  };

  visit('');
  return { entries, truncated, visited };
}
