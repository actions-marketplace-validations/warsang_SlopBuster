import { MANIFEST_FILENAME } from './literals.ts';

export const ECOSYSTEMS = ['node', 'python', 'go', 'rust', 'shell'] as const;

export type Ecosystem = (typeof ECOSYSTEMS)[number];

export interface ToolRecipe {
  readonly adapterId: string;
  readonly label: string;
  readonly ecosystem: Ecosystem;
  readonly argv: readonly string[];
  readonly fallback: readonly string[];
  readonly probe: readonly string[];
  readonly instructions: string | null;
}

interface RawRecipe {
  readonly adapterId: string;
  readonly label: string;
  readonly ecosystem: Ecosystem;
  readonly argv?: readonly string[];
  readonly fallback?: readonly string[];
  readonly probe?: readonly string[];
  readonly instructions?: string;
}

const NPM = ['npm', 'install', '--save-dev', '--no-audit', '--no-fund'] as const;

function pipx(pkg: string, module: string): Pick<RawRecipe, 'argv' | 'fallback'> {
  return {
    argv: ['pipx', 'install', pkg],
    fallback: ['python3', '-m', 'pip', 'install', '--user', module],
  };
}

const RAW: readonly RawRecipe[] = [
  {
    adapterId: 'eslint',
    label: 'ESLint',
    ecosystem: 'node',
    argv: [...NPM, 'eslint', '@eslint/js', 'typescript-eslint'],
  },
  {
    adapterId: 'biome',
    label: 'Biome',
    ecosystem: 'node',
    argv: [...NPM, '@biomejs/biome'],
  },
  {
    adapterId: 'tsc',
    label: 'TypeScript typecheck',
    ecosystem: 'node',
    argv: [...NPM, 'typescript'],
  },
  {
    adapterId: 'node-test',
    label: 'node:test',
    ecosystem: 'node',
    instructions: 'node --test ships with Node 22, so there is nothing to install.',
  },
  {
    adapterId: 'ruff',
    label: 'Ruff',
    ecosystem: 'python',
    ...pipx('ruff', 'ruff'),
  },
  {
    adapterId: 'mypy',
    label: 'mypy',
    ecosystem: 'python',
    ...pipx('mypy', 'mypy'),
  },
  {
    adapterId: 'semgrep',
    label: 'Semgrep',
    ecosystem: 'python',
    ...pipx('semgrep', 'semgrep'),
  },
  {
    adapterId: 'desloppify-scan',
    label: 'desloppify scan',
    ecosystem: 'python',
    ...pipx('desloppify', 'desloppify'),
  },
  {
    adapterId: 'desloppify-score',
    label: 'desloppify score',
    ecosystem: 'python',
    ...pipx('desloppify', 'desloppify'),
  },
  {
    adapterId: 'go-vet',
    label: 'go vet',
    ecosystem: 'go',
    instructions: 'go vet ships with the Go toolchain; install Go and there is nothing to fetch.',
  },
  {
    adapterId: 'actionlint',
    label: 'actionlint',
    ecosystem: 'go',
    argv: ['go', 'install', 'github.com/rhysd/actionlint/cmd/actionlint@latest'],
  },
  {
    adapterId: 'gitleaks',
    label: 'gitleaks',
    ecosystem: 'go',
    argv: ['go', 'install', 'github.com/gitleaks/gitleaks/v8@latest'],
    fallback: ['brew', 'install', 'gitleaks'],
  },
  {
    adapterId: 'cargo-clippy',
    label: 'cargo clippy',
    ecosystem: 'rust',
    argv: ['rustup', 'component', 'add', 'clippy'],
    probe: ['cargo', 'clippy', '--version'],
  },
  {
    adapterId: 'shellcheck',
    label: 'ShellCheck',
    ecosystem: 'shell',
    instructions: 'brew install shellcheck, or apt-get install shellcheck on Debian and Ubuntu.',
  },
];

function recipe(raw: RawRecipe): ToolRecipe {
  return {
    adapterId: raw.adapterId,
    label: raw.label,
    ecosystem: raw.ecosystem,
    argv: raw.argv ?? [],
    fallback: raw.fallback ?? [],
    probe: raw.probe ?? [],
    instructions: raw.instructions ?? null,
  };
}

export const TOOLCHAIN: readonly ToolRecipe[] = RAW.map(recipe);

const ROOT_MARKERS: Readonly<Record<Ecosystem, readonly string[]>> = {
  node: [MANIFEST_FILENAME, 'tsconfig.json'],
  python: ['pyproject.toml', 'setup.py', 'requirements.txt', 'Pipfile'],
  go: ['go.mod'],
  rust: ['Cargo.toml'],
  shell: ['.shellcheckrc'],
};

export function detectEcosystems(paths: readonly string[]): readonly Ecosystem[] {
  const present = new Set(paths.map((path) => (path.includes('\\') ? path.replaceAll('\\', '/') : path)));
  const found: Ecosystem[] = [];
  for (const ecosystem of ECOSYSTEMS) {
    const markers = ROOT_MARKERS[ecosystem];
    const hasMarker = markers.some((name) => present.has(name) || [...present].some((path) => path.endsWith(`/${name}`)));
    const hasShell = ecosystem === 'shell' && [...present].some((path) => path.endsWith('.sh'));
    if (hasMarker || hasShell) found.push(ecosystem);
  }
  return found;
}

export interface DeclaredAdapter {
  readonly id: string;
  readonly title: string;
  readonly command: string;
  readonly detected: boolean;
  readonly binaryDriven: boolean;
  readonly reason: string;
}

export type SetupState = 'ready' | 'installable' | 'needs-installer' | 'instructions' | 'not-detected';

export interface SetupTool {
  readonly adapterId: string;
  readonly label: string;
  readonly ecosystem: Ecosystem;
  readonly state: SetupState;
  readonly argv: readonly string[];
  readonly note: string;
}

export interface SetupGroup {
  readonly ecosystem: Ecosystem;
  readonly detected: boolean;
  readonly tools: readonly SetupTool[];
}

export interface SetupPlan {
  readonly groups: readonly SetupGroup[];
}

export interface SetupInput {
  readonly declared: readonly DeclaredAdapter[];
  readonly ready: (adapterId: string) => boolean;
  readonly available: (binary: string) => boolean;
  readonly detected: readonly Ecosystem[];
  readonly only: readonly Ecosystem[] | null;
}

function toolFor(recipeEntry: ToolRecipe, declared: DeclaredAdapter, input: SetupInput): SetupTool {
  const base = {
    adapterId: recipeEntry.adapterId,
    label: recipeEntry.label,
    ecosystem: recipeEntry.ecosystem,
  };
  if (input.ready(recipeEntry.adapterId)) {
    return { ...base, state: 'ready', argv: [], note: 'already ready' };
  }
  if (!declared.detected && !declared.binaryDriven) {
    return {
      ...base,
      state: 'not-detected',
      argv: [],
      note: `the adapter would still skip here: ${declared.reason}`,
    };
  }
  const primary = recipeEntry.argv;
  if (primary.length > 0 && input.available(primary[0] ?? '')) {
    return { ...base, state: 'installable', argv: primary, note: `runs through ${primary[0] ?? ''}` };
  }
  const fallback = recipeEntry.fallback;
  if (fallback.length > 0 && input.available(fallback[0] ?? '')) {
    return { ...base, state: 'installable', argv: fallback, note: `runs through ${fallback[0] ?? ''}` };
  }
  if (recipeEntry.instructions !== null) {
    return { ...base, state: 'instructions', argv: [], note: recipeEntry.instructions };
  }
  const missing = primary.length > 0 ? (primary[0] ?? 'its installer') : (fallback[0] ?? 'its installer');
  return { ...base, state: 'needs-installer', argv: [], note: `${missing} is not on PATH, so this tool cannot be installed here` };
}

export function planSetup(input: SetupInput): SetupPlan {
  const declared = new Map(input.declared.map((entry) => [entry.id, entry]));
  const chosen = ECOSYSTEMS.filter((ecosystem) => input.only === null || input.only.includes(ecosystem));
  const groups: SetupGroup[] = [];
  for (const ecosystem of chosen) {
    const tools = TOOLCHAIN.filter((entry) => entry.ecosystem === ecosystem && declared.has(entry.adapterId)).map(
      (entry) => {
        const owner = declared.get(entry.adapterId);
        const fallback = {
          id: entry.adapterId,
          title: entry.label,
          command: '',
          detected: true,
          binaryDriven: true,
          reason: '',
        };
        return toolFor(entry, owner ?? fallback, input);
      },
    );
    if (tools.length === 0) continue;
    groups.push({ ecosystem, detected: input.detected.includes(ecosystem), tools });
  }
  return { groups };
}

export function planIsEmpty(plan: SetupPlan): boolean {
  return plan.groups.every((group) =>
    group.tools.every((tool) => tool.state === 'ready' || tool.state === 'instructions' || tool.state === 'not-detected'),
  );
}

export interface PlannableTool {
  readonly adapterId: string;
  readonly argv: readonly string[];
}

export function plannedCommands(plan: SetupPlan): readonly PlannableTool[] {
  const seen = new Set<string>();
  const commands: PlannableTool[] = [];
  for (const group of plan.groups) {
    for (const tool of group.tools) {
      if (tool.state !== 'installable') continue;
      const key = tool.argv.join('\u0000');
      if (seen.has(key)) continue;
      seen.add(key);
      commands.push({ adapterId: tool.adapterId, argv: tool.argv });
    }
  }
  return commands;
}

export function planNeedsInstaller(plan: SetupPlan): readonly SetupTool[] {
  return plan.groups.flatMap((group) => group.tools.filter((tool) => tool.state === 'needs-installer'));
}

export type SetupExec = (argv: readonly string[]) => { readonly ok: boolean; readonly output: string };

export interface SetupOutcome {
  readonly adapterId: string;
  readonly argv: readonly string[];
  readonly ok: boolean;
  readonly output: string;
}

export function executeSetup(plan: SetupPlan, exec: SetupExec): readonly SetupOutcome[] {
  const outcomes: SetupOutcome[] = [];
  for (const command of plannedCommands(plan)) {
    const outcome = exec(command.argv);
    outcomes.push({ adapterId: command.adapterId, argv: command.argv, ok: outcome.ok, output: outcome.output });
    if (!outcome.ok) break;
  }
  return outcomes;
}
