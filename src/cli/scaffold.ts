import type { AdapterSpec } from '../core/types.ts';

export function configScaffold(adapters: readonly AdapterSpec[], minScore: number): string {
  const payload = {
    version: 1,
    minScore,
    tolerance: 0.05,
    scopes: [],
    rules: {},
    gates: {
      slop: { weight: 5, blocking: true },
    },
    adapters: adapters.map((adapter) => ({
      id: adapter.id,
      title: adapter.title,
      detect: adapter.detect,
      command: adapter.command,
      args: adapter.args,
      parse: adapter.parse,
      weight: adapter.weight,
      blocking: adapter.blocking,
      enabled: adapter.enabled,
      timeoutMs: adapter.timeoutMs,
      ...(adapter.pattern === undefined ? {} : { pattern: adapter.pattern }),
      ...(adapter.source === undefined ? {} : { source: adapter.source }),
      ...(adapter.artifact === undefined ? {} : { artifact: adapter.artifact }),
      ...(adapter.note === undefined ? {} : { note: adapter.note }),
    })),
    invariants: [],
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export const WORKFLOW_SCAFFOLD = `name: slopbuster

on:
  push:
    branches: [main]
  pull_request:

concurrency:
  group: slopbuster-\${{ github.ref }}
  cancel-in-progress: \${{ github.ref != 'refs/heads/main' }}

permissions:
  contents: read

jobs:
  gate:
    name: slop gate
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false

      - uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Install dependencies
        run: |
          if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

      - name: SlopBuster
        run: npx --yes slopbuster check --format=markdown > slopbuster.md || true && cat slopbuster.md && npx --yes slopbuster check
`;

export const AGENT_SNIPPET = `## Quality gate: SlopBuster

This repository has a mechanical quality gate. Run it before you claim a change works:

\`\`\`bash
slopbuster check
\`\`\`

Rules that bind you:

1. **Fix the finding, do not suppress it.** \`eslint-disable\`, \`@ts-ignore\`, \`# type: ignore\`,
   \`# noqa\` and \`.skip\` are themselves failures (SB301, SB302).
2. **Do not edit \`slopbuster.baseline.json\`.** It is the record of debt the maintainers accepted.
   A higher count fails the gate, and a stale count fails it too.
3. **Do not delete or rename a test to make the gate green.** SB303 and SB305 exist because that works.
4. **No placeholder comments.** \`// ... existing code ...\` and \`// your code here\` fail (SB101).
5. **Report what you did not verify.** If the gate could not run a tool, say so in your summary.
6. **A tool reported as \`marker\` is installed or absent; it is not passing.** Ask which ecosystems this
   project should set up, then run \`slopbuster setup --ecosystems <ids> --yes\`. It installs only the
   adapters the config declares and proves the result with \`doctor\`.
7. **Run \`slopbuster sweep\` before you claim a change works, and answer it.** It lists the values and names
   your change shares with the rest of the tree, and the risk signal each deep lane can see, including the
   lanes you waived. Each row wants an owner, an invariant, or one sentence saying why it is not a concept.
8. **A finding is a class, not an instance.** Name the shape, hunt the other places it is written, fix them
   together, and land a check that fails on the next one. A check that caught one instance and cannot catch
   its sibling is a search box, not a gate.
9. **A change that renders something gets walked, then recorded.** Drive every flow, button and form you
   added in a real browser before you claim it works, and record the flow for the operator. A passing suite
   is not the walk: it covers the flows somebody wrote down, and the one that breaks is the one nobody did.
   No browser is \`not run\`, never a pass.
`;

export const BRIEF_TEMPLATE_HEADER = `# SlopBuster fix brief

Read this before editing. It is generated; do not edit it by hand.

The gate failed. Every finding below was produced by a mechanical check, not by a reviewer's taste.
Your job is to make the code satisfy the check, not to make the check stop reporting.

## Rules of engagement

1. Fix the cause. A suppression comment (\`eslint-disable\`, \`@ts-ignore\`, \`# noqa\`, \`.skip\`) is
   converted straight back into a finding by SB301 and SB302, so it will not help.
2. Never raise a count and never add a file to \`slopbuster.baseline.json\`. Never run
   \`slopbuster baseline\`. Re-baselining is a maintainer decision made in a commit that accepts the
   debt, with a reason.
3. Do not delete a test that fails. Do not rename one either.
4. Stay inside the change you were asked for. Do not reformat, do not tidy while you are here, and
   do not revert work you did not write.
5. If a finding is wrong, say so with the file, the line, and why the rule cannot see the truth.
   A false positive is a rule bug, and it gets fixed in the rule.

## Findings
`;

export const BRIEF_TEMPLATE_FOOTER = `
## Before you say it is done

Run the gate again and paste the real output:

\`\`\`bash
slopbuster check
\`\`\`

If you could not run it, write \`not run\` and say why. An unverified claim is worse than a known gap.
`;
