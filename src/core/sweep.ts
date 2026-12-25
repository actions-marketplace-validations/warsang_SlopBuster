import { ASSURANCE_LANES, LANE_QUESTIONS } from './assurance.ts';
import { isCodeDialect } from './dialects.ts';
import { gatherFiles, MAX_SCANNED_BYTES } from './engine.ts';
import { scanSource } from './lex.ts';
import type { AssuranceLane, ImportedScan, ResolvedConfig, ScanSegment, SourceFile } from './types.ts';

export interface SweepEvidence {
  readonly path: string;
  readonly line: number;
}

export type SweepCandidateKind = 'shared-literal' | 'unit-name';

export interface SweepCandidate {
  readonly kind: SweepCandidateKind;
  readonly value: string;
  readonly files: number;
  readonly evidence: readonly SweepEvidence[];
}

export type SweepLaneState = 'evidence' | 'waived' | 'debt' | 'missing';

export interface SweepLaneRow {
  readonly lane: AssuranceLane;
  readonly state: SweepLaneState;
  readonly files: number;
  readonly evidence: readonly SweepEvidence[];
  readonly question: string;
  readonly note: string | null;
}

export interface SweepReport {
  readonly scanned: number;
  readonly unread: readonly string[];
  readonly candidates: readonly SweepCandidate[];
  readonly lanes: readonly SweepLaneRow[];
}

const MIN_LITERAL_LENGTH = 4;
const MAX_LITERAL_LENGTH = 60;
const MAX_LITERAL_WORDS = 3;
const MIN_FILES = 2;
const MAX_EVIDENCE = 4;

const PRIMITIVE_WORDS: ReadonlySet<string> = new Set([
  'string',
  'number',
  'boolean',
  'object',
  'function',
  'undefined',
  'symbol',
  'bigint',
  'array',
  'null',
  'true',
  'false',
]);

const MODULE_SPECIFIER = /^(\.{1,2}\/|node:|[a-z][\w.-]*\/[\w.-]+$)/i;

const FILE_NAME = /\.(ts|tsx|js|jsx|mjs|cjs|json|md|mdx|ya?ml|toml|css|html|py|rs|go)$/i;

const IMPORT_LINE = /(^\s*import\b|^\s*(pub\s+)?use\s+[A-Za-z_{]|^\s*from\s+[A-Za-z_.]|\bfrom\s+['"]|\b(import|require)\s*\(\s*['"])/;

const PROTOCOL_WORDS: ReadonlySet<string> = new Set([
  'utf8',
  'utf-8',
  'utf16',
  'utf-16',
  'ascii',
  'latin1',
  'hex',
  'base64',
  'json',
  'yaml',
  'xml',
  'html',
  'text',
  'error',
  'warn',
  'info',
  'debug',
  'get',
  'post',
  'put',
  'delete',
  'patch',
  'head',
  'options',
]);

const UNIT_TOKENS: ReadonlySet<string> = new Set([
  'amount',
  'price',
  'cost',
  'cents',
  'dollars',
  'currency',
  'money',
  'tax',
  'total',
  'subtotal',
  'quantity',
  'duration',
  'timeout',
  'delay',
  'interval',
  'millis',
  'seconds',
  'minutes',
  'hours',
  'timestamp',
  'expires',
  'expiry',
  'deadline',
  'status',
  'state',
  'role',
  'roles',
  'permission',
  'locale',
  'timezone',
  'tz',
  'bytes',
  'size',
  'weight',
  'score',
  'rate',
  'percent',
  'ratio',
  'limit',
  'offset',
  'page',
  'version',
  'uuid',
  'email',
  'url',
  'uri',
  'phone',
]);

interface LaneProbe {
  readonly text: readonly RegExp[];
  readonly path: RegExp | null;
}

const LANE_PROBES: Readonly<Record<AssuranceLane, LaneProbe>> = {
  mutation: {
    text: [/\bif\s*\(/, /&&/, /\|\|/, /\?\s/],
    path: null,
  },
  fuzz: {
    text: [/\bJSON\.parse\s*\(/, /\bnew RegExp\s*\(/, /\bsplit\s*\(/],
    path: /(parse|parser|lexer|tokeni[sz]|decode|encode|serial)/i,
  },
  properties: {
    text: [/\bswitch\s*\(/, /\bRecord</, /\.includes\s*\(/, /\bObject\.keys\s*\(/],
    path: null,
  },
  model: {
    text: [/\brenameSync\s*\(/, /\bwriteFileSync\s*\(/, /\btransaction\b/, /\blockFile\b/, /\bretry\b/, /\bqueue\b/],
    path: null,
  },
  dst: {
    text: [
      /\bDate\.now\s*\(/,
      /\bnew Date\s*\(/,
      /\bperformance\.now\s*\(/,
      /\bMath\.random\s*\(/,
      /\bsetTimeout\s*\(/,
      /\bsetInterval\s*\(/,
      /\bhrtime\b/,
    ],
    path: null,
  },
  chaos: {
    text: [
      /\bspawnSync\s*\(/,
      /\bspawn\s*\(/,
      /\bexecSync\s*\(/,
      /\bfetch\s*\(/,
      /\bcreateServer\s*\(/,
      /\bprocess\.env\b/,
    ],
    path: null,
  },
  inventory: {
    text: [/\bas const\b/, /\bnew Map\s*\(/, /\bRecord</, /\benum\s/],
    path: null,
  },
};

function lineStartsOf(text: string): readonly number[] {
  const starts: number[] = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

function lineAt(starts: readonly number[], index: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((starts[middle] as number) <= index) low = middle;
    else high = middle - 1;
  }
  return low + 1;
}

function eligible(file: SourceFile): boolean {
  return file.inScope && !file.isTest && !file.isDoc && !file.isConfig && isCodeDialect(file.dialect);
}

function literalBodyOf(segment: ScanSegment): string | null {
  const text = segment.text;
  if (text.length < 2) return null;
  const quote = text[0];
  if (quote !== '"' && quote !== "'") return null;
  if (text[text.length - 1] !== quote) return null;
  return text.slice(1, -1);
}

function worthOwnership(body: string): boolean {
  if (body.length < MIN_LITERAL_LENGTH || body.length > MAX_LITERAL_LENGTH) return false;
  if (body.includes('\\') || body.includes('\n')) return false;
  if (!/[A-Za-z]/.test(body)) return false;
  if (body.trim().split(/\s+/).length > MAX_LITERAL_WORDS) return false;
  const lower = body.toLowerCase();
  if (PROTOCOL_WORDS.has(lower) || PRIMITIVE_WORDS.has(lower)) return false;
  if (MODULE_SPECIFIER.test(body) || FILE_NAME.test(body)) return false;
  return true;
}

function onImportLine(lines: readonly string[], line: number): boolean {
  const text = lines[line - 1];
  return text !== undefined && IMPORT_LINE.test(text);
}

function tokensOf(identifier: string): readonly string[] {
  return identifier
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .map((token) => token.toLowerCase())
    .filter((token) => token !== '');
}

function hasUnitToken(identifier: string): boolean {
  return tokensOf(identifier).some((token) => UNIT_TOKENS.has(token));
}

function ownedPatterns(config: ResolvedConfig): readonly RegExp[] {
  const patterns: RegExp[] = [];
  for (const invariant of config.invariants) {
    try {
      patterns.push(new RegExp(invariant.pattern));
    } catch {
      continue;
    }
  }
  return patterns;
}

function evidenceOf(hits: ReadonlyMap<string, number>): readonly SweepEvidence[] {
  const paths = [...hits.keys()].sort();
  const evidence: SweepEvidence[] = [];
  for (const path of paths) {
    evidence.push({ path, line: hits.get(path) as number });
    if (evidence.length === MAX_EVIDENCE) break;
  }
  return evidence;
}

function toCandidate(
  kind: SweepCandidateKind,
  groups: ReadonlyMap<string, ReadonlyMap<string, number>>,
): readonly SweepCandidate[] {
  const candidates: SweepCandidate[] = [];
  for (const [value, hits] of groups) {
    if (hits.size < MIN_FILES) continue;
    candidates.push({ kind, value, files: hits.size, evidence: evidenceOf(hits) });
  }
  return candidates;
}

function sharedLiterals(
  files: readonly SourceFile[],
  scans: ReadonlyMap<string, ImportedScan>,
  owned: readonly RegExp[],
): readonly SweepCandidate[] {
  const groups = new Map<string, Map<string, number>>();
  for (const file of files) {
    if (!eligible(file)) continue;
    const scan = scans.get(file.path);
    if (scan === undefined) continue;
    const lines = scan.text.split(/\r\n|\r|\n/);
    for (const segment of scan.strings) {
      if (segment.kind !== 'string') continue;
      if (owned.some((pattern) => pattern.test(segment.text))) continue;
      if (onImportLine(lines, segment.line)) continue;
      const body = literalBodyOf(segment);
      if (body === null || !worthOwnership(body)) continue;
      const hits = groups.get(body) ?? new Map<string, number>();
      if (!hits.has(file.path)) hits.set(file.path, segment.line);
      groups.set(body, hits);
    }
  }
  return toCandidate('shared-literal', groups);
}

function unitNames(files: readonly SourceFile[], scans: ReadonlyMap<string, ImportedScan>): readonly SweepCandidate[] {
  const groups = new Map<string, Map<string, number>>();
  for (const file of files) {
    if (!eligible(file)) continue;
    const scan = scans.get(file.path);
    if (scan === undefined) continue;
    const lines = scan.text.split(/\r\n|\r|\n/);
    const starts = lineStartsOf(scan.masked);
    const identifier = /[A-Za-z_$][A-Za-z0-9_$]*/g;
    let match = identifier.exec(scan.masked);
    while (match !== null) {
      const name = match[0];
      const line = lineAt(starts, match.index);
      if (hasUnitToken(name) && !onImportLine(lines, line)) {
        const hits = groups.get(name) ?? new Map<string, number>();
        if (!hits.has(file.path)) hits.set(file.path, line);
        groups.set(name, hits);
      }
      match = identifier.exec(scan.masked);
    }
  }
  return toCandidate('unit-name', groups);
}

function laneStateOf(config: ResolvedConfig, lane: AssuranceLane): SweepLaneState {
  const entry = config.assurance[lane];
  if (entry === undefined) return 'missing';
  return entry.kind === 'satisfied' ? 'evidence' : entry.kind;
}

function laneNote(state: SweepLaneState, files: number): string | null {
  if (files === 0) return null;
  if (state === 'waived') {
    return `${files} file(s) still carry this signal, so re-read the waiver against them: if the risk applies, the waiver owes evidence or debt instead.`;
  }
  if (state === 'missing') {
    return `${files} file(s) carry this signal and the lane is not classified, so answer it rather than leaving it silent.`;
  }
  if (state === 'debt') {
    return `${files} file(s) carry this signal, which is the work the debt names: check the debt sentence still describes it.`;
  }
  return null;
}

function laneRow(
  lane: AssuranceLane,
  files: readonly SourceFile[],
  scans: ReadonlyMap<string, ImportedScan>,
  config: ResolvedConfig,
): SweepLaneRow {
  const probe = LANE_PROBES[lane];
  const hits = new Map<string, number>();
  for (const file of files) {
    if (!eligible(file)) continue;
    const scan = scans.get(file.path);
    if (scan === undefined) continue;
    let line: number | null = null;
    if (probe.path !== null && probe.path.test(file.path)) line = 1;
    if (line === null) {
      const starts = lineStartsOf(scan.masked);
      for (const expression of probe.text) {
        const at = scan.masked.search(expression);
        if (at === -1) continue;
        const found = lineAt(starts, at);
        line = line === null ? found : Math.min(line, found);
      }
    }
    if (line === null) continue;
    hits.set(file.path, line);
  }
  const state = laneStateOf(config, lane);
  return {
    lane,
    state,
    files: hits.size,
    evidence: evidenceOf(hits),
    question: LANE_QUESTIONS[lane],
    note: laneNote(state, hits.size),
  };
}

function byWeight(left: SweepCandidate, right: SweepCandidate): number {
  if (left.files !== right.files) return right.files - left.files;
  if (left.kind !== right.kind) return left.kind < right.kind ? -1 : 1;
  return left.value < right.value ? -1 : 1;
}

export function sweepOf(
  files: readonly SourceFile[],
  texts: ReadonlyMap<string, string>,
  config: ResolvedConfig,
): SweepReport {
  const scans = new Map<string, ImportedScan>();
  let scanned = 0;
  for (const file of files) {
    if (!eligible(file)) continue;
    scanned += 1;
    scans.set(file.path, scanSource(texts.get(file.path) ?? '', file.language, file.dialect));
  }
  const unread = files
    .filter((file) => eligible(file) && file.bytes > MAX_SCANNED_BYTES)
    .map((file) => file.path)
    .sort();
  const owned = ownedPatterns(config);
  const candidates = [...sharedLiterals(files, scans, owned), ...unitNames(files, scans)].sort(byWeight);
  return {
    scanned,
    unread,
    candidates,
    lanes: ASSURANCE_LANES.map((lane) => laneRow(lane, files, scans, config)),
  };
}

export function sweepTree(root: string, config: ResolvedConfig): SweepReport {
  const built = gatherFiles(root, config);
  return sweepOf(built.files, built.cache, config);
}
