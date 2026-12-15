<p align="center"><img src="assets/logo.svg" width="112" alt="SlopBuster"></p>

# SlopBuster

SlopBuster scores a repository from 0 to 100 and writes the score down. A later change may not take it
down.

It reads the shapes that AI-written code fails at while a reviewer is looking somewhere else: a comment
standing in for code nobody wrote, a test that asserts nothing, an empty `catch` beside the log line
that would have explained the failure, the same twenty lines pasted into a third file.

[![ci](https://github.com/warsang/SlopBuster/actions/workflows/ci.yml/badge.svg)](https://github.com/warsang/SlopBuster/actions/workflows/ci.yml)
[MIT](LICENSE) · [docs](#docs) · [cyber.merovea.tech](https://cyber.merovea.tech)

## How it decides

Two sources feed one number:

- 24 built-in rules for the shapes above. Each has an id, a written reason, and a fix, so a finding can
  be argued with.
- adapters around the tools you already have: ESLint, `tsc`, `node --test`, Ruff, mypy, clippy, `go vet`,
  ShellCheck, Semgrep, gitleaks, actionlint, [desloppify](https://github.com/peteromallet/desloppify), or
  any command that prints `file:line: message` or exits non-zero.

Every finding ends up in the baseline as a counted entry, or as an exemption with a written reason, or
it fails the run. There is no comment that silences a rule, because nothing in a comment can be reviewed.

```mermaid
flowchart LR
  A[Code lands] --> B[slopbuster check]
  B --> C{Score at or above<br/>the floor and the baseline?}
  C -->|yes| D[Exit 0]
  C -->|no| E[Findings, each with a rule id and a fix]
  E --> F[Fix the code]
  F --> B
```

## Getting started

Node 22.18 or newer. No dependencies and no build step: the engine is TypeScript that Node runs directly.

From a checkout of this repository:

```bash
node bin/slopbuster.ts init        # config, CI workflow, agent snippet
node bin/slopbuster.ts baseline    # record where the score starts
node bin/slopbuster.ts check       # run it
```

Installed as a dependency, the same three are `npx slopbuster init`, `npx slopbuster baseline` and
`npx slopbuster check`.

`init` writes `slopbuster.config.json`, `.github/workflows/slopbuster.yml`, `.slopbuster/AGENTS.snippet.md`,
and an `AGENTS.md` when the repository does not have one. `baseline` writes `slopbuster.baseline.json`,
which holds the score and the findings you have decided to live with.

The last lines of a clean run:

```text
SlopBuster score  100.0 / 100   floor 90   baseline 100.0

No new findings.

Verdict  PASS
```

A run that regressed says which rule, where, and how much:

```text
Verdict  FAIL
  SB101: new finding in src/a.ts is not in the ledger. Fix it, or record it deliberately with a reason.
  score 88.4 is below the 90 floor.
```

Run `slopbuster doctor` when a tool you expected reports `skip`. It separates a tool that is installed
and ready from one whose config exists while the binary does not.

## The four numbers

```mermaid
flowchart TD
  S[Repository] --> R[24 built-in rules]
  S --> A[Adapters for tools you have]
  R --> W[Weighted mean across every check]
  A --> W
  W --> SC[Score, 0 to 100]
  SC --> D{Floor · baseline · ledger}
  D -->|clear| P[Exit 0]
  D -->|any regression| F[Exit 1 with reasons]
```

| Number | Where it lives | What it decides |
| --- | --- | --- |
| score | computed on every run | below the floor fails the run |
| floor | `minScore`, 90 by default | the lowest score a tree may sit at |
| baseline | `slopbuster.baseline.json` | a merge may not lower the recorded score |
| ledger | inside the baseline | a counted finding may shrink and may not grow |

`slopbuster baseline --prune` removes ledger entries you paid off. `exemptions` in the same file hold
findings nobody can act on, and each one needs a written reason or the config is rejected.

## The rules

24 rules in seven families. `slopbuster rules` lists them and `slopbuster explain SB301` prints the
reason and the fix.

| Family | Rules | Examples |
| --- | --- | --- |
| Comments | SB101 to SB106 | `// ... existing code ...`, comments that narrate the diff, emoji, transcript text, a `shortcut:` with no upgrade trigger |
| Dead weight | SB201 to SB203 | empty `catch`, a swallowed promise, a wrapper that forwards its arguments, an unused dependency |
| Tests | SB302 to SB305 | `.only`, `.skip`, a test case with no assertion, `expect(x).toBe(x)`, a scope with no tests |
| Duplication | SB401, SB402 | the same run of lines in two places, one literal owned by three files |
| Structure | SB501 to SB503 | an oversized file, an oversized function, control flow nested past eight levels |
| Hygiene | SB301, SB601 to SB604 | any inline suppression, editor artifacts, `.env`, whitespace noise, a literal credential |
| Invariants | SB701 | a fact with one declared owner whose copies disagree |

Those rules read six languages out of the box: TypeScript, JavaScript, Python, Go, Rust and shell. Any
other language goes in `dialects`, which gives its files a lexer:

```json
{ "dialects": { ".java": "c-like", ".rb": "hash" } }
```

A tree where nothing is readable fails instead of scoring 100, and files skipped for their language are
listed under **Not checked**. That reasoning is in [Languages](docs/languages.md).

## Adapters

An adapter is a command plus a way to read its output. SlopBuster ships presets and runs one only when it
detects the tool, so a fresh checkout gets whatever is installed and reports the rest as skipped.

```json
{
  "id": "semgrep",
  "detect": ["bin:semgrep"],
  "command": "semgrep",
  "args": ["--error", "--quiet", "--sarif", "--config", "auto"],
  "parse": "sarif",
  "weight": 2,
  "blocking": true,
  "minScore": 90
}
```

Parse modes: `exit`, `stream` with a named-group regex, `eslint-json`, `sarif`, `desloppify`,
`specular-findings`. A tool that is not installed is `skip`, and every report lists it under **Not
checked**. An adapter can also read a report file instead of running a command, which is how a tool too
heavy to invoke on every push still counts.

## Use it from an agent

### The skill

`skills/slopbuster/SKILL.md` tells an agent what it may do while the check is red: fix the rule, never add
a suppression, never edit the baseline, paste real output before claiming the work is done.

```bash
mkdir -p .claude/skills
cp -r /path/to/SlopBuster/skills/slopbuster .claude/skills/
```

Any agent that reads `SKILL.md` files can use it. Hermes takes the repository itself as a tap:

```bash
hermes skills tap add warsang/SlopBuster
```

`skills/assurance/` holds six more, one per deep lane, and each states what evidence that lane needs.

### The MCP server

`bin/slopbuster-mcp.ts` speaks JSON-RPC over stdio and runs the same engine as the CLI. No package to
install beyond the checkout, and no dependencies of its own. The repository ships `.mcp.json`, so a
client that reads that file finds the server already pointed at the checkout.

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

| Tool | Answers |
| --- | --- |
| `slop_check` | the full run: verdict, score, findings grouped by rule with the fix for each |
| `slop_score` | one line with the score and the verdict, built-in rules only |
| `slop_rules` | every rule with its class, weight and severity |
| `slop_explain` | what one rule detects, why, and how to fix it |
| `slop_assurance` | the six risk lanes and which of them are answered |
| `slop_pipeline` | the twelve setup capabilities, their state, and the artefact each one needs |

```mermaid
sequenceDiagram
  participant Agent
  participant MCP as slopbuster-mcp
  participant Engine as engine
  Agent->>MCP: tools/call slop_check
  MCP->>Engine: rules and adapters
  Engine-->>MCP: score, verdict, findings
  MCP-->>Agent: text with rule ids and fixes
```

A call and its answer:

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"slop_score","arguments":{}}}
```

```text
score 93.5 / 100 · verdict fail · floor 90 · baseline none
```

## The deep lanes, and the pipeline around them

Sloppy code is half the problem. The other half is a system that is wrong in a way no linter sees: a
retry that drains a queue twice, a parser that throws on hostile input, a suite that passes when you
delete the logic.

Those need mutation testing, property tests, models, simulation and fault injection, and none of them
belong inside a linter. So SlopBuster carries a ledger: six risk lanes, each answered with evidence that
still exists or waived with a reason someone can argue with. An unanswered lane fails.

```bash
slopbuster assurance          # every lane: evidence, waiver, debt, or missing
slopbuster check --tier deep  # the checks too slow for a pull request
```

The ledger records what you did. The twelve **pipeline capabilities** are what an agent sets up in the
first place, each with a runbook that carries a TypeScript and a Python track:

| Capability | The question it settles |
| --- | --- |
| planning | was this argued before it was written? |
| policy | does this project have rules of its own? |
| tooling | does the language toolchain run on every change? |
| contract | can the frontend and the backend disagree about a field? |
| ontology | are the domain concepts written down once? |
| statechart | does a stateful feature have a model? |
| fuzz | what happens on hostile input? |
| mutation | would a wrong line fail a test? |
| dst | does it survive a hostile clock? |
| model | does the lifecycle hold under interleaving? |
| chaos | what if a dependency vanishes? |
| inventory | is every claimed concept checkable? |

A required capability needs an artifact and a command that fails without it. `proven` and `scaffolded` are
different states, and the difference is whether anything would notice the artifact going away.

```bash
slopbuster pipeline            # all twelve, and the check for each required one
slopbuster doctor --require eslint,tsc   # fails when a tool is a config file with no binary
```

[The pipeline layer](docs/pipeline.md) has the states, the declaration format and the order to adopt them
in. [Deep assurance](docs/assurance.md) covers the six lanes and what each needs from an agent.

## Built on other people's formats

Three projects are consumed rather than reimplemented, each for a format it defines, each vendored
byte for byte at a pinned commit:

- ponytail (MIT): the `shortcut: <ceiling>, <trigger>` marker and its `no-trigger` flag, in SB104.
- Specular (Apache-2.0): the `spec/findings.json` schema, read by an artifact adapter.
- elephant-goldfish-model (Apache-2.0): the design-review protocol, used by the agent.

```bash
slopbuster upstream   # fails on a hash mismatch, an unlisted file, or a wiring that vanished
```

[Upstreams](docs/upstreams.md) has the pins. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) has the licences.

## What it can find in a real run

One run over a mature tree of roughly 2,300 TypeScript and Python files. That tree already had its own
lint policy, a comment ban, a suppression ledger and a code-health floor, so this is what a second
opinion looks like. No config, no baseline, rules only:

```
2315 files in scope · 6.4s · 586 findings · score 50.9 · FAIL
263 error · 82 warning · 241 info
```

| Cluster | n | What the code actually showed |
| --- | --- | --- |
| empty catch | 186 | true positives: `except Exception: pass`, and `} catch {}` beside an audit-log write |
| oversized file | 93 | true: the largest route module is over 3,000 lines |
| assertion-free test | 49 | false: the suite wraps `it()` in a `property()` helper, so the assertion is elsewhere |
| mixed line endings | 41 | true but low value |
| literal secret | 35 | true positives by the rule, every one a deliberate development or test fallback |
| banner comment | 32 | true, mostly Python section separators |
| inline suppression | 15 | true: `# noqa` with a written reason |
| unused dependency | 3 | false: command-line tools in `devDependencies` are never imported |
| placeholder comment | 1 | false: prose containing an ellipsis |

About 15% was noise, concentrated in three rules for structural reasons. Those reasons are written down
under [Known limits](#known-limits) so each new user does not rediscover them.

None of the 586 findings was a bug. The scariest clusters were opened and read: the "hardcoded secret"
was a fallback that throws outside development, the empty catch degraded to "unknown", and the "leaked"
credentials were a secret scanner's own expected-output fixtures. These rules describe the shape of the
code, and code can have the wrong shape and still work. Correctness is the deep lanes' problem.

Two things to know before you read your own first report:

- A secret rule will fire in any repository that vendors a scanner's fixtures. A project that keeps a
  secret scanner's expected output as test data will always trip a credential rule on its own fixtures,
  and no pattern tuning fixes that.
- Agreement is the useful signal. Roughly 1,700 TypeScript files in that tree sat under a policy that
  bans comments, and the comment rules barely fired in them: the 43 comment findings were almost all in
  Python or vendored code. When two independent rule sets both find nothing in a file, that agreement
  tells you more than both of them finding the same thing.

## Known limits

Written down from the run above, so you can calibrate before you trust a number.

- Test helpers hide assertions from SB303. A suite that wraps `it()` in its own helper, or puts its
  assertions inside a property-test generator, produces false positives. Expect them wherever a custom
  runner exists.
- SB203 reads the manifest only. A command-line tool in `devDependencies` never gets imported, so it is
  reported as unused, and a type-only import looks the same.
- SB101 can mistake prose for a placeholder. A comment containing an ellipsis while explaining something
  reads to the rule like a stub.
- Vendored code is scored. If a repository carries someone else's assets, add them to `ignore`
  (`public/`, `vendor/`, `third_party/`) or the score is partly about code nobody can fix.
- Line-ending findings are noise on Windows. With `core.autocrlf` on, mixed-ending reports describe the
  checkout more than the code.
- `slopbuster doctor` separates `ready` from `marker`. `marker` means the tool's config exists while its
  binary does not: that check skips, and every report lists it under **Not checked**.
- The built-in rules read six languages. Anything else is a blind spot until you declare it under
  `dialects`. A tree where nothing is readable is an error, and partial coverage appears under **Not
  checked**. See [Languages](docs/languages.md).
- A finding points at a shape. Someone still has to read the code and decide.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | pass |
| 1 | a check failed, or the baseline caught a regression |
| 2 | bad usage or bad config |
| 3 | SlopBuster could not run |

## Docs

| Page | What it answers |
| --- | --- |
| [Principles](docs/principles.md) | the thirteen rules the design follows, and where each came from |
| [Rules](docs/rules.md) | every rule, its reason, its options, and what is not checked |
| [Languages](docs/languages.md) | which languages are read, how to declare another, what a blind spot does |
| [Scoring](docs/scoring.md) | the arithmetic behind the score and the verdict |
| [Checks and adapters](docs/gates.md) | adapters, parse modes, artifact sources and floors |
| [Deep assurance](docs/assurance.md) | the six risk lanes and what each needs from an agent |
| [Pipeline](docs/pipeline.md) | the twelve capabilities, the six states, and the order to adopt them |
| [Upstreams](docs/upstreams.md) | what is vendored, from which commit, and why the files are copied |
| [Integration](docs/integration.md) | CI, hooks, agents, monorepos |
| [skills/](skills/) | the agent skills, one per deep lane |

## Development

```bash
node --test "test/**/*.test.ts"   # rules, baseline states, CLI, MCP
node bin/slopbuster.ts check      # this repository, on itself
node bin/slopbuster.ts doctor     # what is installed and what is not
```

This repository runs its own check on itself, with one recorded exemption: the file that defines the
detectors contains the phrases they look for. That exemption sits in `slopbuster.baseline.json` with its
reason, and it is the only one.

## License

MIT.

Built by [Merovea](https://cyber.merovea.tech).
