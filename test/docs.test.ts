import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PIPELINE_MACHINE } from '../src/core/pipeline.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const KINDS: ReadonlySet<string> = new Set([
  'flowchart',
  'graph',
  'stateDiagram-v2',
  'stateDiagram',
  'sequenceDiagram',
  'classDiagram',
  'erDiagram',
  'journey',
  'gantt',
  'pie',
  'mindmap',
]);

const PAGES_WITH_A_FLOW: readonly string[] = [
  'README.md',
  'docs/pipeline.md',
  'docs/gates.md',
  'docs/scoring.md',
  'docs/rules.md',
  'docs/assurance.md',
  'docs/sweep.md',
  'docs/integration.md',
  'docs/languages.md',
  'docs/principles.md',
  'docs/upstreams.md',
  'docs/releasing.md',
  'skills/assurance/SKILL.md',
  'skills/slopbuster/SKILL.md',
  'skills/pipeline-tooling/SKILL.md',
  'integrations/README.md',
];

interface Diagram {
  readonly file: string;
  readonly kind: string;
  readonly body: string;
}

interface Scan {
  readonly diagrams: readonly Diagram[];
  readonly unclosed: boolean;
}

function scan(text: string, file: string): Scan {
  const lines = text.split('\n');
  const diagrams: Diagram[] = [];
  let fence: string | null = null;
  let language = '';
  let buffer: string[] = [];
  for (const line of lines) {
    const marker = /^\s*(`{3,})\s*([A-Za-z0-9_-]*)\s*$/.exec(line);
    if (fence === null) {
      if (marker !== null) {
        fence = marker[1] ?? '```';
        language = (marker[2] ?? '').toLowerCase();
        buffer = [];
      }
      continue;
    }
    const closes = marker !== null && (marker[1]?.length ?? 0) >= fence.length;
    if (closes) {
      if (language === 'mermaid') {
        const body = buffer.join('\n');
        const first = body.split('\n').find((entry) => entry.trim() !== '') ?? '';
        diagrams.push({ file, kind: first.trim().split(/[\s{]/)[0] ?? '', body });
      }
      fence = null;
      language = '';
      buffer = [];
      continue;
    }
    buffer.push(line);
  }
  return { diagrams, unclosed: fence !== null };
}

function definedNodes(body: string): Set<string> {
  const found = new Set<string>();
  for (const match of body.matchAll(/(?:^|\s)([A-Za-z_][\w-]*)\s*(?:[[({])/g)) {
    if (match[1] !== undefined) found.add(match[1]);
  }
  for (const match of body.matchAll(/^\s*subgraph\s+([A-Za-z_][\w-]*)/gm)) {
    if (match[1] !== undefined) found.add(match[1]);
  }
  return found;
}

function stripLabels(body: string): string {
  let out = body;
  for (let pass = 0; pass < 4; pass += 1) {
    out = out
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\{[^}]*\}/g, '')
      .replace(/\([^)]*\)/g, '')
      .replace(/\|[^|\n]*\|/g, '');
  }
  return out;
}

function edgeNodes(body: string): readonly string[] {
  const bare = stripLabels(body);
  const found: string[] = [];
  for (const match of bare.matchAll(/-->|---|-\.->|==>|--o|--x/g)) {
    const start = match.index ?? 0;
    const before = /([A-Za-z_][\w-]*)\s*$/.exec(bare.slice(0, start));
    const after = /^\s*([A-Za-z_][\w-]*)/.exec(bare.slice(start + match[0].length));
    if (before?.[1] !== undefined) found.push(before[1]);
    if (after?.[1] !== undefined) found.push(after[1]);
  }
  return found;
}

function problems(diagram: Diagram): readonly string[] {
  const found: string[] = [];
  if (!KINDS.has(diagram.kind)) {
    found.push(`${diagram.file}: unknown diagram type ${diagram.kind === '' ? '(empty)' : diagram.kind}`);
  }
  if (/[[({]\s*[\])}]/.exec(diagram.body) !== null) found.push(`${diagram.file}: a node label is empty`);
  if (diagram.kind === 'flowchart' || diagram.kind === 'graph') {
    const defined = definedNodes(diagram.body);
    for (const name of edgeNodes(diagram.body)) {
      if (name === 'end') {
        found.push(`${diagram.file}: end is reserved and cannot be a node id`);
        continue;
      }
      if (!defined.has(name)) found.push(`${diagram.file}: edge uses ${name} without defining it`);
    }
  }
  return found;
}

function markdownFiles(): readonly string[] {
  const skills = readdirSync(join(ROOT, 'skills'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `skills/${entry.name}/SKILL.md`)
    .filter((path) => existsSync(join(ROOT, path)));
  const docs = readdirSync(join(ROOT, 'docs'))
    .filter((entry) => entry.endsWith('.md'))
    .map((entry) => `docs/${entry}`);
  return ['README.md', 'AGENTS.md', 'CONTRIBUTING.md', 'integrations/README.md', ...docs, ...skills];
}

test('every mermaid diagram is structurally valid', () => {
  const found: string[] = [];
  for (const file of markdownFiles()) {
    const result = scan(readFileSync(join(ROOT, file), 'utf8'), file);
    if (result.unclosed) found.push(`${file}: a code fence is never closed`);
    for (const diagram of result.diagrams) found.push(...problems(diagram));
  }
  assert.deepEqual(found, []);
});

test('every page that owns a flow carries a diagram for it', () => {
  const bare = PAGES_WITH_A_FLOW.filter((file) => {
    const result = scan(readFileSync(join(ROOT, file), 'utf8'), file);
    return result.diagrams.length === 0;
  });
  assert.deepEqual(bare, [], 'these pages describe a flow with no picture');
});

test('no diagram is pasted into two files', () => {
  const seen = new Map<string, string>();
  const clashes: string[] = [];
  for (const file of markdownFiles()) {
    for (const diagram of scan(readFileSync(join(ROOT, file), 'utf8'), file).diagrams) {
      const key = diagram.body.replace(/\s+/g, ' ').trim();
      const owner = seen.get(key);
      if (owner !== undefined && owner !== file) clashes.push(`${file} repeats the diagram in ${owner}`);
      else seen.set(key, file);
    }
  }
  assert.deepEqual(clashes, []);
});

test('the pipeline page draws the machine the code owns, down to the arrow', () => {
  const file = 'docs/pipeline.md';
  const diagram = scan(readFileSync(join(ROOT, file), 'utf8'), file).diagrams.find(
    (entry) => entry.kind === 'stateDiagram-v2',
  );
  assert.ok(diagram, `${file} has no state machine for the six states, so the picture lives nowhere`);
  const edges = new Set<string>();
  const states = new Set<string>();
  for (const line of diagram.body.split('\n')) {
    const match = /^\s*([A-Za-z_][\w-]*)\s*-->\s*([A-Za-z_][\w-]*)\s*(?::.*)?$/.exec(line);
    if (match === null) continue;
    const from = match[1] as string;
    const to = match[2] as string;
    states.add(to);
    if (from !== '[*]') states.add(from);
    if (from !== '[*]') edges.add(`${from} -> ${to}`);
  }
  const declared = PIPELINE_MACHINE.transitions.map((transition) => `${transition.from} -> ${transition.to}`);
  assert.deepEqual(
    [...edges].sort(),
    [...new Set(declared)].sort(),
    'the drawn machine and the owned machine disagree about an arrow',
  );
  assert.deepEqual(
    [...states].sort(),
    [...PIPELINE_MACHINE.states].sort(),
    'the drawn machine and the owned machine disagree about a state',
  );
});
