import type { SourceFile } from './types.ts';
import { CODE_EXTENSIONS, extensionOf, isCodeDialect } from './dialects.ts';

export interface Coverage {
  readonly scannable: number;
  readonly unscannable: number;
  readonly extensions: readonly string[];
}

export function coverageOf(files: readonly SourceFile[]): Coverage {
  let scannable = 0;
  let unscannable = 0;
  const extensions = new Set<string>();
  for (const file of files) {
    if (isCodeDialect(file.dialect)) {
      if (file.inScope) scannable += 1;
      continue;
    }
    const extension = extensionOf(file.path);
    if (!CODE_EXTENSIONS.has(extension)) continue;
    unscannable += 1;
    extensions.add(extension);
  }
  return { scannable, unscannable, extensions: [...extensions].sort() };
}

export function blindSpotNote(coverage: Coverage): string {
  return `no source file the built-in rules can read: ${coverage.unscannable} file(s) in ${coverage.extensions.join(', ')} belong to a language they do not parse, so this gate would pass on an empty scan. Declare those extensions under "dialects", or rely on adapters for this repository.`;
}
