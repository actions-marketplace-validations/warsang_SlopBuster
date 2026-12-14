import type { AdapterSpec } from './types.ts';

const JAVASCRIPT_AND_TYPESCRIPT: readonly AdapterSpec[] = [
  {
    id: 'eslint',
    title: 'ESLint',
    detect: ['file:eslint.config.*', 'file:.eslintrc*'],
    command: 'eslint',
    args: ['.', '--max-warnings', '0', '--format', 'json'],
    parse: 'eslint-json',
    weight: 3,
    blocking: true,
    enabled: true,
    timeoutMs: 900_000,
    note: 'one warning fails the gate, exactly like an error',
  },
  {
    id: 'biome',
    title: 'Biome',
    detect: ['file:biome.json', 'file:biome.jsonc'],
    command: 'biome',
    args: ['check', '--reporter=summary'],
    parse: 'stream',
    weight: 2,
    blocking: true,
    enabled: true,
    timeoutMs: 300_000,
    pattern: '^(?<file>[^\\s:][^:]*?):(?<line>\\d+)(?::(?<column>\\d+))?\\s+(?<message>.+)$',
  },
  {
    id: 'tsc',
    title: 'TypeScript typecheck',
    detect: ['file:tsconfig.*json'],
    command: 'tsc',
    args: ['--noEmit'],
    parse: 'stream',
    weight: 3,
    blocking: true,
    enabled: true,
    timeoutMs: 900_000,
    pattern: '^(?<file>[^\\s(].*?)\\((?<line>\\d+),(?<column>\\d+)\\):\\s+(?<message>.+)$',
  },
  {
    id: 'node-test',
    title: 'node:test',
    detect: ['file:**/*.test.ts', 'file:**/*.test.js', 'file:**/*.test.mjs', 'file:**/*.test.tsx'],
    command: 'node',
    args: ['--test', '--test-reporter=spec'],
    parse: 'exit',
    weight: 3,
    blocking: true,
    enabled: true,
    timeoutMs: 1_800_000,
    note: 'runs the suite the repository already has; a failing test is a failing gate',
  },
];

const PYTHON: readonly AdapterSpec[] = [
  {
    id: 'ruff',
    title: 'Ruff',
    detect: ['file:ruff.toml', 'file:.ruff.toml'],
    command: 'ruff',
    args: ['check', '--output-format', 'concise', '.'],
    parse: 'stream',
    weight: 2,
    blocking: true,
    enabled: true,
    timeoutMs: 300_000,
    pattern: '^(?<file>[^\\s:][^:]*?):(?<line>\\d+)(?::(?<column>\\d+))?:\\s+(?<message>.+)$',
  },
  {
    id: 'mypy',
    title: 'mypy',
    detect: ['file:mypy.ini', 'file:.mypy.ini'],
    command: 'mypy',
    args: ['.', '--no-error-summary', '--show-column-numbers'],
    parse: 'stream',
    weight: 2,
    blocking: true,
    enabled: true,
    timeoutMs: 900_000,
    pattern: '^(?<file>[^\\s:][^:]*?):(?<line>\\d+):(?<column>\\d+):\\s+(?:error|note|warning):\\s+(?<message>.+)$',
  },
];

const SYSTEMS: readonly AdapterSpec[] = [
  {
    id: 'go-vet',
    title: 'go vet',
    detect: ['file:go.mod'],
    command: 'go',
    args: ['vet', './...'],
    parse: 'exit',
    weight: 2,
    blocking: true,
    enabled: true,
    timeoutMs: 600_000,
  },
  {
    id: 'cargo-clippy',
    title: 'clippy',
    detect: ['file:Cargo.toml'],
    command: 'cargo',
    args: ['clippy', '--all-targets', '--', '-D', 'warnings'],
    parse: 'exit',
    weight: 2,
    blocking: true,
    enabled: true,
    timeoutMs: 900_000,
  },
  {
    id: 'shellcheck',
    title: 'ShellCheck',
    detect: ['bin:shellcheck'],
    command: 'shellcheck',
    args: ['--format=gcc', '--severity=warning', '**/*.sh'],
    parse: 'stream',
    weight: 1,
    blocking: false,
    enabled: true,
    timeoutMs: 300_000,
  },
];

const SCANNERS: readonly AdapterSpec[] = [
  {
    id: 'semgrep',
    title: 'Semgrep',
    detect: ['bin:semgrep'],
    command: 'semgrep',
    args: ['--error', '--quiet', '--sarif', '--config', 'auto'],
    parse: 'sarif',
    weight: 2,
    blocking: true,
    enabled: true,
    timeoutMs: 1_800_000,
    note: 'the auto ruleset needs network access on first run',
  },
  {
    id: 'gitleaks',
    title: 'gitleaks',
    detect: ['bin:gitleaks', 'file:.gitleaks.toml'],
    command: 'gitleaks',
    args: ['detect', '--no-banner', '--redact'],
    parse: 'exit',
    weight: 3,
    blocking: true,
    enabled: true,
    timeoutMs: 300_000,
  },
  {
    id: 'actionlint',
    title: 'actionlint',
    detect: ['bin:actionlint'],
    command: 'actionlint',
    args: [],
    parse: 'stream',
    weight: 1,
    blocking: false,
    enabled: true,
    timeoutMs: 300_000,
    pattern: '^(?<file>[^\\s:][^:]*?):(?<line>\\d+)(?::(?<column>\\d+))?:\\s+(?<message>.+)$',
  },
];

const HEALTH_SCANNERS: readonly AdapterSpec[] = [
  {
    id: 'desloppify-scan',
    title: 'desloppify scan',
    detect: ['bin:desloppify'],
    command: 'desloppify',
    args: ['scan', '--path', '.', '--profile', 'ci', '--no-badge'],
    parse: 'exit',
    weight: 1,
    blocking: false,
    enabled: true,
    timeoutMs: 600_000,
    note: 'must run before desloppify-score: the score is read from the state this leaves behind',
  },
  {
    id: 'desloppify-score',
    title: 'desloppify score',
    detect: ['bin:desloppify'],
    command: 'desloppify',
    args: ['status', '--json'],
    parse: 'desloppify',
    weight: 2,
    blocking: true,
    enabled: true,
    timeoutMs: 120_000,
    minimumScore: 76,
    note: 'desloppify measures on its own scale, so 76 is the lowest floor a config may set for it',
  },
];

const FORMAL: readonly AdapterSpec[] = [
  {
    id: 'specular-findings',
    title: 'Specular findings',
    detect: ['artifact:spec/findings.json'],
    source: 'artifact',
    artifact: 'spec/findings.json',
    parse: 'specular-findings',
    weight: 2,
    blocking: true,
    enabled: true,
    timeoutMs: 5_000,
    note: 'reads the artifact Specular leaves behind; Specular needs Java and TLC, so it is never executed here',
  },
];

export function presetAdapters(): readonly AdapterSpec[] {
  return [...JAVASCRIPT_AND_TYPESCRIPT, ...PYTHON, ...SYSTEMS, ...SCANNERS, ...FORMAL];
}

export function healthScannerAdapters(): readonly AdapterSpec[] {
  return HEALTH_SCANNERS;
}

export function formalAdapters(): readonly AdapterSpec[] {
  return FORMAL;
}

export function scaffoldAdapters(): readonly AdapterSpec[] {
  return [...presetAdapters(), ...healthScannerAdapters()];
}
