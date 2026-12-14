export const MANIFEST_FILENAME = 'package.json';

export const DEPENDENCY_DIRECTORY = 'node_modules';

export const GIT_DIRECTORY = '.git';

export const CONFIG_FILENAME = 'slopbuster.config.json';

export const BASELINE_FILENAME = 'slopbuster.baseline.json';

export const CONFIG_FILENAMES: readonly string[] = [
  'tsconfig.json',
  'jsx.config.json',
  CONFIG_FILENAME,
  'pyproject.toml',
  'Cargo.toml',
  'go.mod',
  'Makefile',
  'Dockerfile',
];
