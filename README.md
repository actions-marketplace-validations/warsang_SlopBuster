<p align="center"><img src="assets/logo.svg" width="112" alt="SlopBuster"></p>

# SlopBuster

A repository can pass every linter and still be wrong in the ways that cost money. A retry drains the
queue twice under load. A parser throws on the input nobody typed. The frontend and the backend disagree
about a field name and only the browser notices. The suite goes green when you delete the logic. Linters
see shapes, and those failures live in behaviour that nobody wrote down.

SlopBuster is a working method for that second half. Thirteen capabilities describe what a project of your
shape needs, and each one carries a runbook an agent follows: the artifact to create, a TypeScript track,
a Python track, and the command that proves the result. SlopBuster records which capabilities are proven
and fails a run that claims one without proof.

Underneath sits the cheap layer: 24 rules for the shapes AI-written code fails at, and 15 presets that
wrap the tools a project already uses. They feed one score, written to a file, that a later change may
not take down.

Node 22.18 or newer. No dependencies. From a checkout the engine runs as TypeScript with no build step; the
npm package ships compiled output, because Node will not strip types inside `node_modules`.

[![ci](https://github.com/warsang/SlopBuster/actions/workflows/ci.yml/badge.svg)](https://github.com/warsang/SlopBuster/actions/workflows/ci.yml)
[MIT](LICENSE) · [docs](#docs) · [cyber.merovea.tech](https://cyber.merovea.tech)

```mermaid
flowchart LR
  A[An agent reads<br/>one runbook] --> B[Creates the artifact]
  B --> C[Writes the check command]
  C --> D[slopbuster pipeline]
  D -->|check exits 0| E[proven]
  D -->|check fails or the artifact is gone| F[broken]
  F --> C
```

## The thirteen capabilities

Each one settles a question, and a runbook says how to answer it in your language.

| Capability | The question it settles | What proves it |
| --- | --- | --- |
| planning | was this change argued before it was written, and closed once it is built? | the review protocol, and a record per risky change, with its diagram and its closing pass |
| policy | does this project have rules of its own? | a project rule, plus a fixture that must fire on it |
| tooling | do the linters and type checkers run on every change? | a `doctor --require` run over the tools the project uses |
| contract | can the frontend and the backend disagree about a field? | a schema the server owns, and a check that regenerates the client |
| webui | can every flow the interface offers survive a click by something that did not write it? | a browser suite per flow, a recorder, and the flows each change drove |
| ontology | are the domain concepts written down once? | a glossary, branded types, and invariant rules |
| statechart | does a stateful feature have a model? | a machine definition, and tests that walk it |
| fuzz | what happens on hostile input? | a property suite, and a target over the parser |
| mutation | would a wrong line fail a test? | a mutation score above a floor |
| dst | does the system survive a hostile clock? | a harness that owns the clock, the scheduler and the network |
| model | does the lifecycle hold under interleaving? | a model, and a bounded search that finished |
| chaos | what does it do when a dependency vanishes? | a fault-injection suite that removes each one |
| inventory | is every claimed concept checkable? | the ledger pairing each concept with its check |

Six of these are the deep-risk lanes this project started from: mutation, fuzz, model, dst, chaos and
inventory. They answer risks the code already carries. The other seven arrive earlier, when whole families
of defect can still be kept out of the code.

The thirteen run in one order, and a change meets them between two reviews: one of the design, one of
what was built.

```mermaid
flowchart LR
  A[design] --> B[EGM] --> C[ponytail] --> D[plan diagram]
  D --> V{you validate it}
  V -->|changes requested| B
  V -->|approved| E[the code] --> F[slopbuster pipeline] --> G[walking every new flow]
  G --> H[EGM]
  H --> I[Specular] --> J[fix] --> H
  H -->|no Blocker| K[the recording and the built diagram]
```

`egm-review` before the code, then `ponytail` on the plan it leaves standing, then the plan diagram, which
you validate before any code is written. After the code: `slopbuster pipeline`, every new flow walked in a
real browser, then EGM again on what was built, then Specular's reproduction, then the fixes. Recurse until
a pass reports no Blocker; a Blocker that survives two iterations goes into the record as unresolved rather
than looping. The flow the change added is then recorded once, next to the built diagram, and both are
shown to you. Both diagrams and the recording reach the pull request body once you approve them, so review
starts from the shape and from the screen rather than from the diff. The full description, including when
the loop is required, is [docs/pipeline.md](docs/pipeline.md#the-loop-around-the-thirteen).

Every capability has a runbook under `skills/`, and [skills/pipeline/SKILL.md](skills/pipeline/SKILL.md)
routes to all thirteen. An agent that installs one skill gets the map; an agent that installs all of them
can take a repository from nothing to a pipeline that proves itself.

## How a capability becomes proven

A capability is declared in `slopbuster.config.json` with the artifacts it produces and a command that
fails without them:

```json
{
  "pipeline": {
    "required": ["tooling", "contract"],
    "tooling": {
      "evidence": ["eslint.config.mjs", "tsconfig.json"],
      "check": ["node", "scripts/check-tooling.mjs"]
    },
    "contract": {
      "evidence": ["contract/openapi.yaml"],
      "check": ["node", "scripts/check-contract.mjs"]
    },
    "mutation": {
      "debt": "Stryker is not installed yet, and the suite has never been measured against injected faults."
    }
  }
}
```

`check` is an argv array, so the same config behaves the same on every platform. It has to exit non-zero
when the artifact is deleted or stops working. A check that passes with the artifact removed proves
nothing, and it is worse than no check at all, because it will be trusted.

| State | Meaning | Fails a required capability |
| --- | --- | --- |
| missing | no entry in config | yes |
| scaffolded | the artifact exists, and nothing checks it | yes |
| proven | the artifact exists and the check exits 0 | no |
| broken | it was declared and is now gone, or the check failed | yes |
| waived | the capability does not apply, with a written reason | no |
| debt | it applies and the work is not done, with a written reason | yes |

A waiver is a claim about the code. Debt is a note about work you have not done. The tool enforces that
the sentence exists and runs to eight words; a reviewer decides whether it is true.

| Command | What it settles |
| --- | --- |
| `slopbuster check` | a required capability is declared, and its evidence exists |
| `slopbuster check --tier deep` | the same, and every declared check command passes |
| `slopbuster pipeline` | all thirteen, each with its state, and the check for every required one |
| `slopbuster doctor --require a,b` | the named tools are `ready`, where `marker` counts as a failure |
| `slopbuster sweep` | what the whole tree shares: values with no owner, unit-bearing names, and the signal each risk lane can see |

That split is deliberate. A mutation run or a model check takes minutes, so it belongs in the nightly
job. A check too slow to run is a check that gets deleted.

Five rows from a project partway through:

```text
pipeline  13 capabilities · 2 required

 * tooling     proven       eslint.config.mjs, tsconfig.json · check passed: node scripts/check-tooling.mjs
 * contract    proven       contract/openapi.yaml · check passed: node scripts/check-contract.mjs
   fuzz        missing      not classified. It asks: What happens to the parser when the input is hostile rather than typical?
   mutation    debt         Stryker is not installed yet, and the suite has never been measured against injected faults.

2 proven · 0 problem(s) among the required ones
```

## The corpus, not just the diff

The gate scores the change. `slopbuster sweep` reads the tree the change landed in, because that is where
the same word already means something else:

```bash
slopbuster sweep
```

```text
sweep  52 code file(s) · 155 ontology candidate(s) · 6 lanes

candidates are questions, not findings: nothing here fails a run

literals  a value written in two files with no invariant owning it
  'warning'          12 file(s)  src/core/baseline.ts:14, src/core/config.ts:87
  'zero-tolerance'    7 file(s)  src/core/score.ts:21, src/core/types.ts:23

names  a word that carries a unit or a closed set, used in two files
  weight            18 file(s)  src/cli/commands.ts:208, src/cli/scaffold.ts:11
  timeoutMs          9 file(s)  src/cli/commands.ts:406, src/cli/scaffold.ts:23

lanes  the signal each risk lane can see in the tree
  dst        waived      2 file(s)  src/core/engine.ts:196, src/core/exec.ts:73
      2 file(s) still carry this signal, so re-read the waiver against them: if the risk applies,
      the waiver owes evidence or debt instead.
```

That is this repository answering about itself: its own vocabulary — `'zero-tolerance'`, `weight`,
`timeoutMs` — never written down in one place, and a `dst` waiver that the tree still carries clock reads
for. Abridged, and a snapshot: counts and line numbers move with the tree, so run it for your own.

Two answers follow, and both land in the change rather than in a cleanup:

- **Ontology.** Every row gets an owner, an invariant, or one sentence saying why it is not a concept. The
  unit nobody wrote down becomes a branded type or a value object.
- **Lanes.** A waived lane that the tree still signals is re-read: the risk may have arrived after the
  waiver was written. A lane the change grew gets coverage that reaches the new surface.

The command cannot decide either answer, so it never fails a run. See [The sweep](docs/sweep.md).

## What each runbook puts in place

Each runbook names the tools, the file to create, the command that proves it, and the trap that makes the
check worthless if you get it wrong. A repository follows one track per capability.

| Capability | TypeScript track | Python track |
| --- | --- | --- |
| planning | ponytail's `shortcut:` markers, Specular's finding format, the review protocol | the same |
| policy | a rule in `slopbuster.config.json`, plus a fixture that must fire | the same |
| tooling | ESLint, `tsc --noEmit`, gitleaks | Ruff, mypy, gitleaks |
| contract | openapi-typescript, or ts-rest and oRPC where the server is TypeScript too | pydantic models, `app.openapi()`, a regenerated client |
| ontology | branded types, and SB701 invariants that read the glossary | `NewType` or pydantic models, and the same invariants |
| statechart | xstate, with `@xstate/test` walking the machine | python-statemachine, with pytest walking it |
| fuzz | fast-check over the parser boundary | Hypothesis over the same boundary |
| mutation | Stryker, with a floor that fails the build | mutmut, with the same floor |
| dst | a harness that owns the clock, the scheduler and the network | the same |
| model | TLA+ and TLC on the lifecycle that matters | TLA+ and TLC, since the model describes both |
| chaos | fault injection that removes one dependency at a time | the same |
| inventory | the ledger, and a check that reads it | the same |

## Getting started

```mermaid
flowchart TD
  I[slopbuster init] --> S[slopbuster setup]
  S --> B[slopbuster baseline]
  B --> C[slopbuster check]
  C --> P[slopbuster pipeline]
  P --> R{Which capabilities<br/>apply here?}
  R -->|required| A[Hand the runbook to an agent]
  A --> V[Declare evidence<br/>and a check]
  V --> P
  R -->|does not apply| W[Waive it in one sentence]
  W --> P
```

```bash
node bin/slopbuster.ts init        # config, CI workflow, agent snippet
node bin/slopbuster.ts setup       # the declared toolchain, per ecosystem, and what is missing
node bin/slopbuster.ts baseline    # record where the score starts
node bin/slopbuster.ts check       # run the rules and the adapters
node bin/slopbuster.ts sweep       # the tree's shared values and the signals each lane sees
node bin/slopbuster.ts pipeline    # the thirteen capabilities, and their state
```

Every command answers one question, and the answer is a file or an exit code rather than an opinion:

```mermaid
flowchart TD
  Q{what are you asking?} -->|is this code sloppy| CHK[slopbuster check]
  Q -->|just the number| SCORE[slopbuster score]
  Q -->|what is installed here| DOC[slopbuster doctor]
  Q -->|install what is missing| SETUP[slopbuster setup]
  Q -->|which capabilities are proven| PIPE[slopbuster pipeline]
  Q -->|are the deep risks answered| ASSURE[slopbuster assurance]
  Q -->|why did this rule fire| EXPLAIN[slopbuster explain SB301]
  Q -->|may this merge| MERGE[slopbuster merge-gate]
  CHK --> OUT[score, findings, and the Not checked list]
  SCORE --> OUT
  DOC --> STATE[ready, marker or skipped, per adapter]
  SETUP --> STATE
  PIPE --> CAP[six states, thirteen capabilities]
  ASSURE --> LANE[evidence, waiver or debt, per lane]
```

Installed from npm (`npm i -D slopbuster`), the same are `npx slopbuster init`, `npx slopbuster setup`,
`npx slopbuster baseline`, `npx slopbuster check`, `npx slopbuster sweep` and `npx slopbuster pipeline`.

`init` writes `slopbuster.config.json`, `.github/workflows/slopbuster.yml`, `.slopbuster/AGENTS.snippet.md`,
and an `AGENTS.md` when the repository does not have one. `baseline` writes `slopbuster.baseline.json`,
which holds the score and the findings you have decided to live with.

`init` declares the presets; it does not install them, which is how a fresh project ends up with a dozen
tools that report `marker` and a green gate over the ones that silently skipped. `setup` closes that gap:

```bash
slopbuster setup                                   # the plan per ecosystem; installs nothing
slopbuster setup --ecosystems node,python --yes    # run the installers, then prove it with doctor
```

It groups the adapters your config declares and the machine is missing, prints the exact argv for each,
and runs them only when you name the ecosystems and pass `--yes`. An adapter that detects on a project file
is installed only where that file exists: ESLint into a repository with no `eslint.config.mjs` would be a
dependency nothing runs, so setup says `n/a` instead. A scanner that detects on its own binary, such as
Semgrep or gitleaks, has no such config to wait for and is installed when you ask for it. `node` installs through npm, `python`
through `pipx` with a `python3 -m pip` fallback, `go` and `rust` through their own installers, and `shell`
prints the brew or apt command rather than running it. No `sudo`, nothing interactive, and no adapter the
config does not declare: a preset nobody asked for is nobody's problem. It finishes by re-reading each
adapter, so "installed" is `doctor` evidence rather than a claim.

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

Then pick the capabilities your project needs, open the runbook, and give it to the agent that is writing
the code. `slopbuster doctor` answers the other half of the question: which tools are installed and which
are config files with no binary behind them.

## The score underneath

The thirteen capabilities describe machinery. The score describes the code in front of you, and it comes
from two sources:

- 24 built-in rules for the shapes above. Each has an id, a written reason, and a fix, so a finding can
  be argued with.
- 15 adapter presets for the tools a project already has: ESLint, Biome, `tsc`, `node --test`, Ruff, mypy,
  `go vet`, clippy, ShellCheck, Semgrep, gitleaks, actionlint,
  [desloppify](https://github.com/peteromallet/desloppify), and Specular's findings file. An adapter of
  your own is a command that prints `file:line: message` or exits non-zero.

Every finding ends up in the baseline as a counted entry, or as an exemption with a written reason, or it
fails the run. There is no comment that silences a rule, because nothing in a comment can be reviewed.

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

### The skills

The runbooks are skills. Each one states the question, the artifact, the two tracks and the command that
fails until the work is done, so an agent can follow it without inventing the shape of the result.

```bash
mkdir -p .claude/skills
cp -r /path/to/SlopBuster/skills/pipeline .claude/skills/
cp -r /path/to/SlopBuster/skills/pipeline-contract .claude/skills/   # one runbook per capability you need
cp -r /path/to/SlopBuster/skills/slopbuster .claude/skills/          # what to do while a run is red
```

| Skill | When an agent reads it |
| --- | --- |
| `skills/pipeline/` | before touching a project's quality setup: the thirteen, their order, the states |
| `skills/pipeline-*` | one capability at a time, from plan to a check command that passes |
| `skills/assurance/` | a deep lane is claimed and the evidence needs checking |
| `skills/pipeline-bugclass/` | any check or incident found one bug, and the rest of the class is still out there |
| `skills/slopbuster/` | a run is red and the agent has to fix the code rather than the report |

Any agent that reads `SKILL.md` files can use them. Hermes takes the repository itself as a tap:

```bash
hermes skills tap add warsang/SlopBuster
```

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
| `slop_pipeline` | which of the thirteen are proven, scaffolded, missing or carried as debt |
| `slop_check` | the full run: verdict, score, findings grouped by rule with the fix for each |
| `slop_score` | one line with the score and the verdict, built-in rules only |
| `slop_rules` | every rule with its class, weight and severity |
| `slop_explain` | what one rule detects, why, and how to fix it |
| `slop_assurance` | the six risk lanes and which of them are answered |

```mermaid
sequenceDiagram
  participant Agent
  participant MCP as slopbuster-mcp
  participant Engine as engine
  Agent->>MCP: tools/call slop_pipeline
  MCP->>Engine: read config, stat evidence
  Engine-->>MCP: thirteen rows with state
  MCP-->>Agent: which runbook to open next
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

## Built on other people's formats

Three projects are consumed rather than reimplemented, each for a format it defines, each vendored
byte for byte at a pinned commit:

- ponytail (MIT): the `shortcut: <ceiling>, <trigger>` marker and its `no-trigger` flag, in SB104.
- Specular (Apache-2.0): the `spec/findings.json` schema, read by an artifact adapter.
- elephant-goldfish-model (Apache-2.0): the design-review protocol, used by the planning runbook.

```bash
slopbuster upstream   # fails on a hash mismatch, an unlisted file, or a wiring that vanished
```

[Upstreams](docs/upstreams.md) has the pins. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) has the licences.

## What the rules find in a real run

This is the cheap layer on its own, which is the part a stranger reads first and then over-trusts. One run
over a mature tree of roughly 2,300 TypeScript and Python files. That tree already had its own lint
policy, a comment ban, a suppression ledger and a code-health floor, so this is what a second opinion
looks like. No config, no baseline, rules only:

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
credentials were a secret scanner's own expected-output fixtures.

That result is the argument for the thirteen capabilities. Rules describe the shape of code, and code can
have the wrong shape and still work. The empty catch beside the audit-log write is a hundred times more
convincing when a chaos run removes the audit service and shows what the caller receives. Correctness
belongs to the lanes, and the score is what keeps the cheap layer honest.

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
- The pipeline layer checks that a capability is declared and that its command exits 0. It cannot judge
  whether the artifact is any good: a bad contract schema still passes if the client is generated from it.
- A finding points at a shape. Someone still has to read the code and decide.
- `slopbuster sweep` proposes and never decides. A repeated word can be a protocol constant, and a clock
  read can have nothing to do with time behaviour, so its rows are questions and its exit code is always 0.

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
| [Pipeline](docs/pipeline.md) | the thirteen capabilities, the six states, and the order to adopt them |
| [Deep assurance](docs/assurance.md) | the six risk lanes and what each needs from an agent |
| [The sweep](docs/sweep.md) | the corpus-wide candidates, the lane signals, and the two moments each runs |
| [Principles](docs/principles.md) | the thirteen rules the design follows, and where each came from |
| [Rules](docs/rules.md) | every rule, its reason, its options, and what is not checked |
| [Languages](docs/languages.md) | which languages are read, how to declare another, what a blind spot does |
| [Scoring](docs/scoring.md) | the arithmetic behind the score and the verdict |
| [Checks and adapters](docs/gates.md) | adapters, parse modes, artifact sources and floors |
| [Upstreams](docs/upstreams.md) | what is vendored, from which commit, and why the files are copied |
| [Integration](docs/integration.md) | CI, hooks, agents, monorepos |
| [Releasing](docs/releasing.md) | the two version files, what a publish ships, and what triggers the registry |
| [skills/](skills/) | the runbooks, one per capability, and the skills that map them |

## Development

```bash
node --test "test/**/*.test.ts"   # rules, baseline states, pipeline, CLI, MCP
npm run build                     # dist/, the shape the npm package ships
node bin/slopbuster.ts check      # this repository, on itself
node bin/slopbuster.ts pipeline   # this repository's own capabilities
node bin/slopbuster.ts doctor     # what is installed and what is not
```

This repository runs its own check on itself, with one recorded exemption: the file that defines the
detectors contains the phrases they look for. That exemption sits in `slopbuster.baseline.json` with its
reason, and it is the only one.

It also declares one capability of its own, `tooling`, checked by
`slopbuster doctor --require eslint,tsc`, which is why `slopbuster pipeline` reports it as proven.

## License

MIT.

Built by [Merovea](https://cyber.merovea.tech).
