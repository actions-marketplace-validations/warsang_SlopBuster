# Integrating SlopBuster

Three layers, and each one works on its own:

1. **CI** — the ratchet. Nobody merges a regression.
2. **The agent** — the gate runs before the agent says "done", and the brief says how to fix what it
   found.
3. **The developer's machine** — a pre-commit hook or a `npm run` script, so most of it never reaches CI.

## The three layers, wired

```mermaid
flowchart TD
  DEV[a developer machine] --> HOOK[pre-commit: built-in rules only, a fraction of a second]
  DEV --> SCRIPT[npm run check]
  AGENT[an agent] --> AGFILE[AGENTS.md: the rules it must not break]
  AGENT --> SKILL[skills: one runbook per decision]
  AGENT --> MCP[MCP: slop_check · slop_score · slop_rules · slop_explain · slop_assurance · slop_pipeline]
  HOOK --> RULES[24 built-in rules]
  SCRIPT --> FULL[the full gate, adapters included]
  AGFILE --> FULL
  SKILL --> FULL
  MCP --> FULL
  FULL --> CI[CI: the ratchet nobody merges past]
  CI --> NIGHT[nightly: --tier deep]
```

## Set up

```bash
npx slopbuster init        # config, .github/workflows/slopbuster.yml, AGENTS.md, .slopbuster/
slopbuster baseline        # record today's state: from now on only regressions fail
slopbuster check           # run it
```

`init` never overwrites a file that exists. When `AGENTS.md` is already there it writes
`.slopbuster/AGENTS.snippet.md` and tells you to append it yourself.

Put `slopbuster` in the project so the version is pinned:

```bash
npm install --save-dev slopbuster
```

## Adopting it on a repository that is already messy

The floor is a target, not a starting point.

1. `slopbuster init` and `slopbuster baseline`. The baseline records the score you actually have.
2. Read `slopbuster check --verbose` and fix the zero-tolerance findings first. They are the ones that
   are always wrong, and there are usually few.
3. Raise `minScore` toward 90 as the score climbs. `slopbuster baseline` again to move the recorded
   score with it.
4. When the score reaches the floor, set `minScore` to that floor and stop re-baselining upward. From
   here the ratchet holds the line on its own.

Do not skip step 3 by setting `minScore: 100` on day one. A gate that fails on every commit gets
disabled, and a disabled gate is worse than none.

## CI

A minimal workflow, which `init` writes for you:

```yaml
name: slopbuster
on:
  pull_request:
permissions:
  contents: read
jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - run: npm ci
      - run: npx slopbuster check
```

Add SARIF so findings appear in the pull request's code scanning tab:

```yaml
      - run: npx slopbuster check --format=sarif > slopbuster.sarif
        continue-on-error: true
      - uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: slopbuster.sarif
```

Add a markdown comment for reviewers:

```yaml
      - run: npx slopbuster check --format=markdown > slopbuster.md
        continue-on-error: true
      - run: gh pr comment "$PR" --body-file slopbuster.md
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          PR: ${{ github.event.pull_request.number }}
```

Exit codes: `0` pass, `1` gate failed, `2` bad usage or config, `3` SlopBuster could not run. Treat `2`
and `3` as failures too: a gate that cannot run must not be a green check.

### Pin the actions, and let the merge gate name its checks

Two things make the difference between a CI file that describes a gate and one that enforces it.

**Pin every action by commit sha.** A tag can move under you, and the workflow is the thing that decides
whether anything else is allowed to merge:

```yaml
- uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5
  with:
    persist-credentials: false
```

**List the required checks by name.** A workflow that is renamed, misspelled or removed reports nothing,
and "everything that ran is green" is then true and useless:

```json
{
  "requiredChecks": ["test", "slop gate", "typecheck", "lint", "upstream pins"]
}
```

```bash
slopbuster merge-gate        # exits 1 unless every required check reported green
```

A check that is required but never reported fails the gate and is named in the output, so a renamed
workflow job breaks the merge gate instead of quietly removing a gate. When `requiredChecks` is empty,
the gate demands that every reported check be green and says so, which is weaker but never useless.

### The Action, when you would rather not author the steps

The repository is a GitHub Action, so a workflow can call the gate instead of installing and invoking it.
The action brings its own Node, runs the engine from its own checkout, and scores your workspace:

```yaml
- uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5
  with:
    persist-credentials: false
- uses: warsang/SlopBuster@v0.2.0
  with:
    args: --no-adapters
```

| Input | Default | What it does |
| --- | --- | --- |
| `path` | `.` | the directory to score, relative to the workspace |
| `args` | empty | extra arguments for `slopbuster check`, such as `--strict` or `--tier deep` |
| `format` | `text` | `text`, `json`, `sarif` or `markdown` |
| `node-version` | `22.18` | the interpreter; the engine runs TypeScript directly, so anything older fails |

The action installs Node and nothing else. Your own linters are your project's dependencies, so a
repository that wants the ESLint and tsc adapters to report instead of `skip` still runs `npm ci` before
the action, or passes `--no-adapters` and uses the built-in rules alone.

The action's ref is the version of the engine you get, and it is not necessarily the version in your
`devDependencies`. A repository that pins `slopbuster@0.1.2` locally and calls `@v0.2.0` here is scored by
two different engines; pin the ref to the release you develop against.

A tag is created with each release, after `npm publish`, in the order [Releasing](releasing.md) describes.
Until the tag for a version exists, pin the commit sha.

## Agents

### Any agent that reads `AGENTS.md`

`init` writes the rules of engagement there, and they are the part that matters:

- run the gate before claiming anything works, and paste the real output;
- never add a suppression;
- never touch the baseline;
- no placeholder comments, no narration comments, no assertion-free tests;
- say what you did not check.

### Any agent that supports skills

[`skills/slopbuster/SKILL.md`](../skills/slopbuster/SKILL.md) is a plain skill file with no dependencies.
Copy the `skills/slopbuster` directory into the location your agent reads:

| Agent | Location |
| --- | --- |
| Claude Code | `.claude/skills/slopbuster/` or `~/.claude/skills/slopbuster/` |
| Codex | `.agents/skills/slopbuster/` or `~/.agents/skills/slopbuster/` |
| Cursor | `.cursor/skills/slopbuster/` |
| GitHub Copilot CLI | `.github/skills/slopbuster/` |
| Gemini CLI | `.gemini/skills/slopbuster/` |
| Windsurf | `.windsurf/skills/slopbuster/` |
| Vibe | `.vibe/skills/slopbuster/` or `~/.vibe/skills/slopbuster/` |

### Any agent that speaks MCP

`bin/slopbuster-mcp.ts` serves the engine over JSON-RPC on stdio, with no dependency of its own. Point a
client at the file:

```json
{
  "mcpServers": {
    "slopbuster": {
      "command": "node",
      "args": ["/absolute/path/to/SlopBuster/bin/slopbuster-mcp.ts"]
    }
  }
}
```

The server exposes `slop_check`, `slop_score`, `slop_rules`, `slop_explain`, `slop_assurance` and
`slop_pipeline`. Each answers with text: the verdict, the score, and the findings grouped by rule with
the fix for each. The tool result is data about the code, and a client that treats a finding's text as
an instruction has been compromised by the repository it is reading.

### Install it from an agent's store

Two stores take the repository itself, with no form and no review, because both read a file from a public
repository:

```bash
# Claude Code: the repository is a plugin marketplace with one plugin in it
/plugin marketplace add warsang/SlopBuster
/plugin install slopbuster@slopbuster
```

```bash
# Gemini CLI: the repository is an extension
gemini extensions install https://github.com/warsang/SlopBuster --ref v0.2.0
```

`.claude-plugin/marketplace.json` lists the plugin and `.claude-plugin/plugin.json` is its manifest;
`gemini-extension.json` is the extension's. Both point at the same engine, and both pick up `skills/` and
`.mcp.json` without either file restating them.

The extension gallery indexes a repository that carries the `gemini-cli-extension` topic, has
`gemini-extension.json` at the root, and is tagged. The extension runs the engine as TypeScript from the
checkout, so it needs Node 22.18 or newer, the same floor the package declares.

`Dockerfile` builds the same engine as a stdio MCP server for registries that run a container, which is how
Glama decides whether a server is discoverable at all: it builds every server it lists, and withholds
distribution when its own inferred build fails.

### The brief

`slopbuster brief` writes `.slopbuster/brief.md`: the failing findings grouped by rule, the fix for each,
the rules of engagement, and the instruction to re-run the gate and paste the output. Point an agent at
that file instead of pasting a wall of CLI output into a prompt, because the brief is data with a fixed
protocol around it, and the agent cannot mistake a finding's text for an instruction.

`.slopbuster/brief.md` is generated, so keep it out of version control.

## Hooks

A pre-commit hook that runs the fast part only, so a commit does not wait for a full type-check:

```bash
slopbuster check --gates slop
```

The same command works as a pre-push hook or a `npm run` script:

```json
{
  "scripts": {
    "slop": "slopbuster check"
  }
}
```

## Monorepos

Declare scopes so a tidy package is not diluted by a messy one:

```json
{
  "scopes": [
    { "path": "packages/core", "minScore": 92 },
    { "path": "packages/legacy", "minScore": 70 }
  ]
}
```

Each scope is scored with the built-in rules over its own files. Adapters stay repository-wide. See
[docs/scoring.md](scoring.md).

## Running one tool at a time

```bash
slopbuster check --gates eslint      # one gate
slopbuster check --rules SB301,SB302 # one family
slopbuster check --no-adapters       # built-in rules only, fast
slopbuster doctor                    # what is installed, what is not
slopbuster setup                     # what the config declares and the machine lacks, per ecosystem
```

`--no-adapters` is the right default for a pre-commit hook and for an agent's inner loop: it takes a
fraction of a second and catches the findings that matter most.
