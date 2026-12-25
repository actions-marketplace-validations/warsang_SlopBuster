import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASSURANCE_LANES } from '../src/core/assurance.ts';
import { sweepTree } from '../src/core/sweep.ts';
import type { SweepReport } from '../src/core/sweep.ts';
import { resolveConfig, validateUserConfig } from '../src/core/config.ts';
import { createRepo, removeRepo, runCli } from './helpers.ts';

function sweepOfFiles(
  files: Readonly<Record<string, string>>,
  config: Record<string, unknown> = {},
): SweepReport {
  const root = createRepo(files);
  try {
    const raw = validateUserConfig({ adapters: [], ...config }, '<test>');
    return sweepTree(root, resolveConfig(raw, root.replaceAll('\\', '/')));
  } finally {
    removeRepo(root);
  }
}

function values(report: SweepReport, kind: 'shared-literal' | 'unit-name'): readonly string[] {
  return report.candidates.filter((candidate) => candidate.kind === kind).map((candidate) => candidate.value);
}

const ORDER_STATUS = {
  'src/api/status.ts': "export const STATUSES = ['draft', 'placed', 'paid'] as const;\n",
  'src/web/status.ts': "export const STATUSES = ['draft', 'placed', 'paid'] as const;\n",
};

test('a literal written in two files is a candidate, with the line it appears on', () => {
  const report = sweepOfFiles(ORDER_STATUS);
  const candidate = report.candidates.find((entry) => entry.value === 'draft');
  assert.ok(candidate);
  assert.equal(candidate.files, 2);
  assert.deepEqual(
    candidate.evidence.map((item) => item.path),
    ['src/api/status.ts', 'src/web/status.ts'],
  );
  assert.equal(candidate.evidence[0]?.line, 1);
});

test('a literal that only one file writes is not a shared fact', () => {
  const report = sweepOfFiles({ 'src/a.ts': "export const kind = 'ledger-only';\n" });
  assert.deepEqual(values(report, 'shared-literal'), []);
});

test('a literal an invariant already owns is suppressed, because something checks it', () => {
  const report = sweepOfFiles(
    {
      'src/api/status.ts': "export const STATUSES = ['draft', 'placed', 'refunded'] as const;\n",
      'src/web/status.ts': "export const STATUSES = ['draft', 'placed', 'refunded'] as const;\n",
    },
    {
      invariants: [
        {
          id: 'order-status',
          owner: 'src/api/status.ts',
          copies: ['src/web/status.ts'],
          pattern: "'(draft|placed|paid)'",
        },
      ],
    },
  );
  const literals = values(report, 'shared-literal');
  assert.deepEqual(literals, ['refunded']);
});

test('import specifiers, primitive words and prose are not ontology candidates', () => {
  const report = sweepOfFiles({
    'src/a.ts': [
      "import { x } from '../core/types.ts';",
      "import y from 'node:fs';",
      "export const a = typeof x === 'string';",
      "export const b = 'the gate could not run the checker';",
      '',
    ].join('\n'),
    'src/b.ts': [
      "import { z } from '../core/types.ts';",
      "import w from 'node:fs';",
      "export const c = typeof z === 'number';",
      "export const d = 'the gate could not run the checker';",
      '',
    ].join('\n'),
  });
  const literals = values(report, 'shared-literal');
  assert.ok(!literals.includes('../core/types.ts'));
  assert.ok(!literals.includes('node:fs'));
  assert.ok(!literals.includes('string'));
  assert.ok(!literals.includes('number'));
  assert.ok(!literals.includes('the gate could not run the checker'));
});

test('a unit-bearing name used in two files is a candidate, and one file is not', () => {
  const report = sweepOfFiles({
    'src/ledger.ts': 'export interface Entry { amount: number; }\n',
    'src/invoice.ts': 'export interface Invoice { amount: number; }\n',
    'src/other.ts': 'export interface Other { quantity: number; }\n',
  });
  assert.deepEqual(values(report, 'unit-name'), ['amount']);
});

test('a name is read from code, never from a string or a comment', () => {
  const report = sweepOfFiles({
    'src/a.ts': "export const a = 'amount cents';\n",
    'src/b.ts': '// amount in cents\n',
    'src/c.ts': 'export const c = 1;\n',
  });
  assert.deepEqual(values(report, 'unit-name'), []);
});

test('test files are not swept, because a fixture is not a domain claim', () => {
  const report = sweepOfFiles({
    'src/a.ts': "export const a = 'shared-token';\n",
    'test/b.test.ts': "'shared-token';\n",
  });
  assert.deepEqual(values(report, 'shared-literal'), []);
});

test('a lane that is waived while the tree still carries signals says to re-read the waiver', () => {
  const report = sweepOfFiles(
    {
      'src/clock.ts': 'export const now = () => Date.now();\n',
      'src/b.ts': 'export const b = 1;\n',
    },
    {
      assurance: {
        mutation: { waived: 'The suite has no logic worth measuring with injected faults.' },
        dst: { waived: 'One run is a single synchronous pass with no scheduler to explore.' },
        fuzz: { waived: 'No parser reads hostile input in this tree at all.' },
        model: { waived: 'There is no durable state for a lifecycle model to cover.' },
        chaos: { waived: 'No dependency is assumed present at the wrong moment here.' },
        inventory: { waived: 'The project makes no coverage claim about any concept.' },
      },
    },
  );
  const dst = report.lanes.find((lane) => lane.lane === 'dst');
  assert.equal(dst?.state, 'waived');
  assert.equal(dst?.files, 1);
  assert.match(dst?.note ?? '', /re-read the waiver/);
  const model = report.lanes.find((lane) => lane.lane === 'model');
  assert.equal(model?.files, 0);
  assert.equal(model?.note, null);
});

test('a lane with no entry is missing, and its signal note says so', () => {
  const report = sweepOfFiles({ 'src/clock.ts': 'export const now = () => Date.now();\n' });
  const dst = report.lanes.find((lane) => lane.lane === 'dst');
  assert.equal(dst?.state, 'missing');
  assert.match(dst?.note ?? '', /not classified/);
});

test('every lane is reported whether or not it has a signal', () => {
  const report = sweepOfFiles({ 'src/a.ts': 'export const a = 1;\n' });
  assert.equal(report.lanes.length, ASSURANCE_LANES.length);
  assert.equal(report.scanned, 1);
});

test('the command answers with the candidates and never fails the run', async () => {
  const root = createRepo(ORDER_STATUS);
  try {
    const run = await runCli(['sweep', root]);
    assert.equal(run.code, 0);
    assert.match(run.stdout, /ontology/);
    assert.match(run.stdout, /'draft'/);
    assert.match(run.stdout, /fails no run/);
  } finally {
    removeRepo(root);
  }
});

test('the json format carries every candidate, not only the printed ones', async () => {
  const root = createRepo(ORDER_STATUS);
  try {
    const run = await runCli(['sweep', root, '--format', 'json']);
    assert.equal(run.code, 0);
    const parsed = JSON.parse(run.stdout) as SweepReport;
    assert.equal(parsed.scanned, 2);
    assert.ok(parsed.candidates.some((candidate) => candidate.value === 'draft'));
    assert.equal(parsed.lanes.length, ASSURANCE_LANES.length);
  } finally {
    removeRepo(root);
  }
});

test('a missing lane with no signal still says what it asks, so silence is not an answer', async () => {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    const run = await runCli(['sweep', root]);
    assert.equal(run.code, 0);
    assert.match(run.stdout, /not classified\. It asks:/);
  } finally {
    removeRepo(root);
  }
});

test('a list longer than the screen is truncated with a count, not silently cut', async () => {
  const files: Record<string, string> = {};
  for (let index = 0; index < 25; index += 1) {
    files[`src/left-${index}.ts`] = `export const value = 'shared-token-${index}';\n`;
    files[`src/right-${index}.ts`] = `export const value = 'shared-token-${index}';\n`;
  }
  const root = createRepo(files);
  try {
    const run = await runCli(['sweep', root]);
    assert.equal(run.code, 0);
    assert.match(run.stdout, /more, not shown here/);
    const json = await runCli(['sweep', root, '--format', 'json']);
    const parsed = JSON.parse(json.stdout) as SweepReport;
    assert.equal(parsed.candidates.length, 25);
  } finally {
    removeRepo(root);
  }
});

test('an empty list does not leave a hole where a section should be', async () => {
  const root = createRepo({
    'src/a.ts': "export const a = 'shared-word';\n",
    'src/b.ts': "export const b = 'shared-word';\n",
  });
  try {
    const run = await runCli(['sweep', root]);
    assert.equal(run.code, 0);
    assert.match(run.stdout, /names {2}a word that carries a unit or a closed set/);
    assert.equal(/\n\n\n/.test(run.stdout), false, 'two blank lines read as a section that failed to print');
  } finally {
    removeRepo(root);
  }
});

test('a name that is only imported is not a shared fact, because an import is not a use', () => {
  const report = sweepOfFiles({
    'src/money.ts': 'export const amount = 1;\n',
    'src/a.ts': "import { amount } from './money';\n",
    'src/b.ts': "export { amount } from './money';\n",
  });
  assert.deepEqual(values(report, 'unit-name'), []);
});

test('a name an importer actually uses is shared, and the evidence is the use', () => {
  const report = sweepOfFiles({
    'src/money.ts': 'export const amount = 1;\n',
    'src/a.ts': "import { amount } from './money';\n",
    'src/b.ts': "import { amount } from './money';\nexport const total = amount;\n",
  });
  const candidate = report.candidates.find((entry) => entry.value === 'amount');
  assert.ok(candidate);
  assert.deepEqual(
    candidate.evidence.map((item) => `${item.path}:${item.line}`),
    ['src/b.ts:2', 'src/money.ts:1'],
  );
});

test('a format the sweep cannot produce is refused, not silently answered in text', async () => {
  const root = createRepo({ 'src/a.ts': 'export const a = 1;\n' });
  try {
    const run = await runCli(['sweep', root, '--format', 'sarif']);
    assert.equal(run.code, 2);
    assert.match(run.stderr, /sweep has no sarif format/);
    assert.match(run.stderr, /text or json/);
  } finally {
    removeRepo(root);
  }
});

test('a file too large to read is named, not quietly counted as scanned', async () => {
  const big = `export const big = 'shared-huge';\n${'x'.repeat(4 * 1024 * 1024)}`;
  const root = createRepo({ 'src/small.ts': "export const b = 'shared-huge';\n", 'src/huge.ts': big });
  try {
    const run = await runCli(['sweep', root]);
    assert.equal(run.code, 0);
    assert.match(run.stdout, /not read {2}1 file\(s\) over 4 MB/);
    assert.match(run.stdout, /src\/huge\.ts/);
    const json = JSON.parse((await runCli(['sweep', root, '--format', 'json'])).stdout) as SweepReport;
    assert.deepEqual(json.unread, ['src/huge.ts']);
  } finally {
    removeRepo(root);
  }
});

test('a python import is not a use either, and a python use still is', () => {
  const imported = sweepOfFiles({
    'app/money.py': 'amount = 1\n',
    'app/a.py': 'from app.money import amount\n',
    'app/b.py': 'import app.money\n',
  });
  assert.deepEqual(values(imported, 'unit-name'), []);

  const used = sweepOfFiles({
    'app/money.py': 'amount = 1\n',
    'app/b.py': 'from app.money import amount\nprint(amount)\n',
  });
  const candidate = used.candidates.find((entry) => entry.value === 'amount');
  assert.ok(candidate);
  assert.deepEqual(
    candidate.evidence.map((item) => `${item.path}:${item.line}`),
    ['app/b.py:2', 'app/money.py:1'],
  );
});

test('a rust use statement is not a use, because it names a path', () => {
  const report = sweepOfFiles({
    'src/money.rs': 'pub const amount: i64 = 1;\n',
    'src/a.rs': 'use crate::money::amount;\n',
    'src/b.rs': 'pub use crate::money::amount;\n',
  });
  assert.deepEqual(values(report, 'unit-name'), []);
});
