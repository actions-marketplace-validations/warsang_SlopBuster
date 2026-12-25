import type { Ecosystem } from './toolchain.ts';

export type Language = 'ts' | 'js' | 'py' | 'go' | 'rs' | 'sh' | 'md' | 'json' | 'other';

export type Dialect = 'c-like' | 'python' | 'hash' | 'prose' | 'none';

export type Severity = 'error' | 'warning' | 'info';

export type Status = 'pass' | 'fail' | 'warn' | 'skip' | 'error';

export type Verdict = 'pass' | 'warn' | 'fail';

export type Category =
  | 'comments'
  | 'deadweight'
  | 'tests'
  | 'duplication'
  | 'structure'
  | 'hygiene'
  | 'invariants'
  | 'adapters';

export type RuleClass = 'zero-tolerance' | 'budgeted' | 'advisory';

export type BudgetMode = 'absolute' | 'per-kloc';

export interface Finding {
  readonly rule: string;
  readonly severity: Severity;
  readonly message: string;
  readonly hint: string;
  readonly file?: string | undefined;
  readonly line?: number | undefined;
  readonly column?: number | undefined;
  readonly evidence?: string | undefined;
}

export interface SourceFile {
  readonly path: string;
  readonly abs: string;
  readonly language: Language;
  readonly dialect: Dialect;
  readonly inScope: boolean;
  readonly isTest: boolean;
  readonly isDoc: boolean;
  readonly isConfig: boolean;
  readonly lines: number;
  readonly bytes: number;
}

export interface RuleContext {
  readonly root: string;
  readonly files: readonly SourceFile[];
  readonly config: ResolvedConfig;
  readonly rule: (id: string) => Rule | undefined;
  readonly ruleOptions: (id: string) => RuleOptions;
  readonly read: (file: SourceFile) => string;
  readonly scan: (file: SourceFile) => ImportedScan;
  readonly codeLines: (file: SourceFile) => readonly string[];
  readonly rel: (abs: string) => string;
}

export interface ImportedScan {
  readonly text: string;
  readonly masked: string;
  readonly comments: readonly ScanComment[];
  readonly strings: readonly ScanSegment[];
}

export interface ScanComment {
  readonly kind: 'line' | 'block' | 'docstring';
  readonly text: string;
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
}

export interface ScanSegment {
  readonly kind: 'string' | 'template' | 'regex';
  readonly text: string;
  readonly line: number;
  readonly column: number;
}

export interface RuleOptions {
  readonly [key: string]: unknown;
}

export interface Rule {
  readonly id: string;
  readonly title: string;
  readonly category: Category;
  readonly class: RuleClass;
  readonly severity: Severity;
  readonly weight: number;
  readonly summary: string;
  readonly why: string;
  readonly fix: string;
  readonly budget: number;
  readonly budgetMode: BudgetMode;
  readonly appliesTo: (file: SourceFile) => boolean;
  readonly options: readonly RuleOptionSpec[];
  readonly check: (ctx: RuleContext, options: RuleOptions) => readonly Finding[];
}

export interface RuleOptionSpec {
  readonly name: string;
  readonly type: 'number' | 'string' | 'string[]' | 'boolean';
  readonly default: unknown;
  readonly doc: string;
}

export interface GateResult {
  readonly id: string;
  readonly title: string;
  readonly kind: 'native' | 'adapter';
  readonly status: Status;
  readonly weight: number;
  readonly score: number;
  readonly blocking: boolean;
  readonly findings: readonly Finding[];
  readonly metrics: Readonly<Record<string, number | string>>;
  readonly durationMs: number;
  readonly note?: string | undefined;
  readonly parts: readonly RulePart[];
  readonly exemptionHits?: readonly string[] | undefined;
}

export interface RulePart {
  readonly id: string;
  readonly title: string;
  readonly count: number;
  readonly score: number;
  readonly weight: number;
  readonly class: RuleClass;
  readonly budget: number;
}

export interface Gate {
  readonly id: string;
  readonly title: string;
  readonly kind: 'native' | 'adapter';
  readonly weight: number;
  readonly blocking: boolean;
  readonly enabled: boolean;
  readonly note?: string | undefined;
  readonly run: (run: RunContext) => Promise<GateOutcome> | GateOutcome;
}

export interface RunContext {
  readonly root: string;
  readonly files: readonly SourceFile[];
  readonly config: ResolvedConfig;
  readonly baseline: Baseline | null;
  readonly rule: (id: string) => Rule | undefined;
  readonly ruleOptions: (id: string) => RuleOptions;
  readonly read: (file: SourceFile) => string;
  readonly scan: (file: SourceFile) => ImportedScan;
  readonly codeLines: (file: SourceFile) => readonly string[];
  readonly exec: (command: ExecRequest) => ExecResult;
  readonly rel: (abs: string) => string;
  readonly log: (line: string) => void;
}

export interface GateOutcome {
  readonly status: Status;
  readonly score: number;
  readonly findings?: readonly Finding[] | undefined;
  readonly metrics?: Record<string, number | string> | undefined;
  readonly parts?: readonly RulePart[] | undefined;
  readonly note?: string | undefined;
  readonly exemptionHits?: readonly string[] | undefined;
}

export interface ExecRequest {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly env?: Readonly<Record<string, string>> | undefined;
}

export interface ExecResult {
  readonly ok: boolean;
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly missing: boolean;
  readonly timedOut: boolean;
}

export interface AdapterSpec {
  readonly id: string;
  readonly title: string;
  readonly minScore?: number | undefined;
  readonly minimumScore?: number | undefined;
  readonly detect: readonly string[];
  readonly source?: AdapterSource | undefined;
  readonly tier?: AdapterTier | undefined;
  readonly artifact?: string | undefined;
  readonly command?: string | undefined;
  readonly args?: readonly string[] | undefined;
  readonly parse: ParseMode;
  readonly weight: number;
  readonly blocking: boolean;
  readonly enabled: boolean;
  readonly timeoutMs: number;
  readonly note?: string | undefined;
  readonly pattern?: string | undefined;
  readonly root?: string | undefined;
}

export type AdapterSource = 'command' | 'artifact';

export type AdapterTier = 'fast' | 'deep';

export type AssuranceLane = 'mutation' | 'fuzz' | 'properties' | 'model' | 'dst' | 'chaos' | 'inventory';

export interface AssuranceLaneSatisfied {
  readonly id: AssuranceLane;
  readonly kind: 'satisfied';
  readonly evidence: readonly string[];
  readonly adapter: string | undefined;
}

export interface AssuranceLaneWaived {
  readonly id: AssuranceLane;
  readonly kind: 'waived';
  readonly reason: string;
}

export interface AssuranceLaneDebt {
  readonly id: AssuranceLane;
  readonly kind: 'debt';
  readonly reason: string;
}

export type AssuranceLaneEntry = AssuranceLaneSatisfied | AssuranceLaneWaived | AssuranceLaneDebt;

export type AssuranceLanes = Readonly<Partial<Record<AssuranceLane, AssuranceLaneEntry>>>;

export type PipelineCapability =
  | 'planning'
  | 'policy'
  | 'tooling'
  | 'contract'
  | 'webui'
  | 'ontology'
  | 'statechart'
  | 'properties'
  | 'fuzz'
  | 'mutation'
  | 'dst'
  | 'model'
  | 'chaos'
  | 'inventory';

export interface PipelineEntryEvidence {
  readonly kind: 'evidence';
  readonly evidence: readonly string[];
  readonly check: readonly string[] | undefined;
}

export interface PipelineEntryDebt {
  readonly kind: 'debt';
  readonly reason: string;
}

export interface PipelineEntryWaived {
  readonly kind: 'waived';
  readonly reason: string;
}

export type PipelineEntry = PipelineEntryEvidence | PipelineEntryDebt | PipelineEntryWaived;

export interface PipelineConfig {
  readonly required: readonly PipelineCapability[];
  readonly entries: Readonly<Partial<Record<PipelineCapability, PipelineEntry>>>;
}

export type PipelineStatus = 'missing' | 'scaffolded' | 'proven' | 'broken' | 'debt' | 'waived';

export type ParseMode =
  | 'exit'
  | 'stream'
  | 'eslint-json'
  | 'sarif'
  | 'desloppify'
  | 'specular-findings';

export interface ScopeConfig {
  readonly path: string;
  readonly minScore?: number | undefined;
  readonly weight?: number | undefined;
}

export interface GateConfig {
  readonly enabled?: boolean | 'auto' | undefined;
  readonly weight?: number | undefined;
  readonly blocking?: boolean | undefined;
  readonly command?: string | undefined;
  readonly args?: readonly string[] | undefined;
  readonly timeoutMs?: number | undefined;
  readonly root?: string | undefined;
  readonly note?: string | undefined;
}

export interface InvariantConfig {
  readonly id: string;
  readonly owner: string;
  readonly copies: readonly string[];
  readonly pattern: string;
  readonly reason?: string | undefined;
}

export interface UserConfig {
  readonly version?: number | undefined;
  readonly minScore?: number | undefined;
  readonly tolerance?: number | undefined;
  readonly sources?: readonly string[] | undefined;
  readonly tests?: readonly string[] | undefined;
  readonly docs?: readonly string[] | undefined;
  readonly ignore?: readonly string[] | undefined;
  readonly dialects?: Readonly<Record<string, Dialect>> | undefined;
  readonly scopes?: readonly ScopeConfig[] | undefined;
  readonly rules?: Readonly<Record<string, RuleUserConfig>> | undefined;
  readonly gates?: Readonly<Record<string, GateConfig>> | undefined;
  readonly adapters?: readonly AdapterSpec[] | undefined;
  readonly invariants?: readonly InvariantConfig[] | undefined;
  readonly customGates?: readonly string[] | undefined;
  readonly requiredChecks?: readonly string[] | undefined;
  readonly assurance?: AssuranceLanes | undefined;
  readonly pipeline?: Readonly<Record<string, unknown>> | undefined;
  readonly maxDuplicateBlockLines?: number | undefined;
  readonly minimumDuplicateBlockLines?: number | undefined;
  readonly report?: Readonly<Record<string, unknown>> | undefined;
}

export interface RuleUserConfig {
  readonly enabled?: boolean | undefined;
  readonly severity?: Severity | undefined;
  readonly weight?: number | undefined;
  readonly budget?: number | undefined;
  readonly options?: RuleOptions | undefined;
}

export interface ResolvedConfig {
  readonly version: number;
  readonly root: string;
  readonly minScore: number;
  readonly tolerance: number;
  readonly sources: readonly string[];
  readonly tests: readonly string[];
  readonly docs: readonly string[];
  readonly ignore: readonly string[];
  readonly dialects: Readonly<Record<string, Dialect>>;
  readonly scopes: readonly ScopeConfig[];
  readonly rules: Readonly<Record<string, RuleUserConfig>>;
  readonly gates: Readonly<Record<string, GateConfig>>;
  readonly adapters: readonly AdapterSpec[];
  readonly invariants: readonly InvariantConfig[];
  readonly customGates: readonly string[];
  readonly requiredChecks: readonly string[];
  readonly assurance: AssuranceLanes;
  readonly pipeline: PipelineConfig;
  readonly maxDuplicateBlockLines: number;
  readonly minimumDuplicateBlockLines: number;
  readonly report: Readonly<Record<string, unknown>>;
  readonly explicitRuleIds: readonly string[];
}

export interface BaselineEntry {
  readonly count: number;
  readonly reason?: string | undefined;
}

export interface Baseline {
  readonly version: number;
  readonly note: string;
  readonly score: number;
  readonly minScore: number;
  readonly ledger: Readonly<Record<string, Readonly<Record<string, BaselineEntry>>>>;
  readonly exemptions: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly scopes: Readonly<Record<string, number>>;
}

export interface RatchetViolation {
  readonly kind: 'new' | 'grown' | 'stale' | 'score' | 'floor';
  readonly rule: string;
  readonly file: string;
  readonly severity: Severity;
  readonly message: string;
}

export interface RunResult {
  readonly configVersion: number;
  readonly root: string;
  readonly verdict: Verdict;
  readonly score: number;
  readonly minScore: number;
  readonly baselineScore: number | null;
  readonly tolerance: number;
  readonly gates: readonly GateResult[];
  readonly findings: readonly Finding[];
  readonly ratchet: readonly RatchetViolation[];
  readonly reasons: readonly string[];
  readonly fileCount: number;
  readonly durationMs: number;
  readonly adaptersSkipped: readonly AdapterSkip[];
  readonly unverified: readonly string[];
}

export interface AdapterSkip {
  readonly id: string;
  readonly title: string;
  readonly reason: string;
}

export interface CliOptions {
  readonly command: string;
  readonly targets: readonly string[];
  readonly format: 'text' | 'json' | 'sarif' | 'markdown';
  readonly quiet: boolean;
  readonly verbose: boolean;
  readonly color: boolean;
  readonly configPath: string | null;
  readonly baselinePath: string | null;
  readonly gates: readonly string[] | null;
  readonly rules: readonly string[] | null;
  readonly minScore: number | null;
  readonly noAdapters: boolean;
  readonly noNative: boolean;
  readonly strict: boolean;
  readonly tier: AdapterTier;
  readonly requireReady: readonly string[] | null;
  readonly write: boolean;
  readonly help: boolean;
  readonly version: boolean;
  readonly baselineMode: 'update' | 'prune' | 'init';
  readonly ecosystems: readonly Ecosystem[] | null;
  readonly yes: boolean;
}
