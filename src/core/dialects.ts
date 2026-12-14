import type { Dialect, Language } from './types.ts';

const DIALECT_BY_LANGUAGE: Readonly<Record<Language, Dialect>> = {
  ts: 'c-like',
  js: 'c-like',
  go: 'c-like',
  rs: 'c-like',
  py: 'python',
  sh: 'hash',
  md: 'prose',
  json: 'none',
  other: 'none',
};

export const CONFIGURABLE_DIALECTS: readonly Dialect[] = ['c-like', 'python', 'hash'];

export const CODE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.adb',
  '.ads',
  '.c',
  '.cc',
  '.clj',
  '.cljs',
  '.cpp',
  '.cr',
  '.cs',
  '.cxx',
  '.dart',
  '.elm',
  '.ex',
  '.exs',
  '.fs',
  '.groovy',
  '.h',
  '.hh',
  '.hpp',
  '.hs',
  '.java',
  '.jl',
  '.kt',
  '.kts',
  '.lua',
  '.m',
  '.ml',
  '.mm',
  '.nim',
  '.php',
  '.pl',
  '.pm',
  '.r',
  '.rake',
  '.rb',
  '.scala',
  '.sol',
  '.sql',
  '.swift',
  '.vb',
  '.zig',
]);

export function dialectOf(language: Language): Dialect {
  return DIALECT_BY_LANGUAGE[language];
}

export function isCodeDialect(dialect: Dialect): boolean {
  return dialect === 'c-like' || dialect === 'python' || dialect === 'hash';
}

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot).toLowerCase();
}

export function resolveDialect(
  path: string,
  language: Language,
  overrides: Readonly<Record<string, Dialect>>,
): Dialect {
  const override = overrides[extensionOf(path)];
  return override ?? dialectOf(language);
}

export function sourcesWithDialects(
  sources: readonly string[],
  overrides: Readonly<Record<string, Dialect>>,
): readonly string[] {
  const declared = Object.keys(overrides).map((extension) => `**/*${extension}`);
  if (declared.length === 0) return sources;
  return [...new Set([...sources, ...declared])];
}
