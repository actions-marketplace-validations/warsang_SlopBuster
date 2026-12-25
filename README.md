<div align="center">

<a href="https://cyber.merovea.tech"><img src="assets/logo.svg" alt="SlopBuster, a ratcheted quality gate for AI-written code" width="128"/></a>

# SlopBuster

### Prove the change, not just lint it.

A **score for the code in front of you** that a merge may not lower, and fourteen capabilities a project<br/>
proves with a command. The rules find the shapes AI-written code fails at. The runbooks find the behaviour.

Open source, MIT · 24 rules in 7 families · 15 presets for the tools you already run · 14 capability runbooks<br/>
MCP server and agent skills · Node 22.18 or newer, no dependencies

**New: SlopBuster 0.2.0.** The gate now installs by reference, so a workflow adds `uses: warsang/SlopBuster@v0.2.0` and drops the install step. `webui` is the thirteenth capability, `properties` the fourteenth, and `slopbuster sweep` reads the whole tree for shared values and lane signals · [Release notes](https://github.com/warsang/SlopBuster/releases/tag/v0.2.0) · [Versioning](#versioning-and-stability)

**[Quickstart](#quickstart-60-seconds)** · **[Capabilities](#the-fourteen-capabilities)** · **[Rules](#the-rules-and-the-tools-you-already-have)** · **[Agents](#use-it-from-an-agent)** · **[Docs](#docs)** · **[Issues](https://github.com/warsang/SlopBuster/issues)** · **[Contributing](CONTRIBUTING.md)**

<a href="https://www.npmjs.com/package/slopbuster"><img src="https://img.shields.io/badge/npm%20i%20--D-slopbuster-CB3837?style=for-the-badge&logo=npm&logoColor=white" alt="Install slopbuster from npm" height="44"/></a>

[![ci](https://github.com/warsang/SlopBuster/actions/workflows/ci.yml/badge.svg)](https://github.com/warsang/SlopBuster/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/slopbuster?label=npm&logo=npm&logoColor=white)](https://www.npmjs.com/package/slopbuster)
[![downloads](https://img.shields.io/npm/dm/slopbuster?label=downloads)](https://www.npmjs.com/package/slopbuster)
[![Release](https://img.shields.io/github/v/release/warsang/SlopBuster?color=e5484d&label=release)](https://github.com/warsang/SlopBuster/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-22.18%2B-339933?logo=node.js&logoColor=white)](package.json)

</div>

A repository can pass every linter and still be wrong in the ways that cost money. A retry drains the
queue twice under load. A parser throws on the input nobody typed. The suite goes green when you delete
the logic. Linters see shapes, and those failures live in behaviour that nobody wrote down.

| What a reviewer asks | Why a linter cannot answer it | With SlopBuster |
| --- | --- | --- |
| Did this change make the tree worse? | A linter reports the rule it knows, not the tree the change lands in | A score, a floor, and a recorded baseline a merge may not lower |
| Is this capability proven, or only claimed? | Nothing in the source says which risk it answers | Fourteen capabilities, each with evidence and a command that fails without it |
| Would a wrong line fail a test? | An assertion-free test has the shape a linter accepts | The mutation lane, until a score above a floor is measured |
| What did this change leave unchecked? | A skipped tool looks like a clean file in the report | Every run lists **Not checked**, with the reason it skipped |

SlopBuster scores a repository for AI-written slop, fails a change that lowers the score, and hands an
agent a runbook for each risk the project carries. It works in two layers. The cheap one is 24 rules and
15 presets over the code in front of you. The other is fourteen capabilities, each a risk that needs
proof, each with a runbook that names the artifact and the command that proves it.

- **One score, one floor.** The rules and the adapters you already run become a number out of 100. A run
  below `minScore` fails, and a merge may not lower the recorded baseline.
- **A ledger, not a comment.** Every finding is counted in `slopbuster.baseline.json`, exempted with a
  written reason, or it fails the run. A suppression is itself a finding, so nothing in a comment can
  silence a rule.
- **Fourteen capabilities.** Each one is a risk a project carries: a contract that can drift, a state
  machine nobody walked, a dependency that can vanish. Each has a runbook with the artifact to create and
  the command that stays red until it is there.
- **Proof, not a checkbox.** `pipeline` prints the state of all fourteen. `assurance` answers the seven deep
  lanes with evidence that still exists, or with a waiver of at least one real sentence.
- **Two tiers.** The fast facts run on every push. Mutation, model checks and chaos runs take minutes, so
  they run with `--tier deep` in the nightly job. A check too slow to run is a check that gets deleted.
- **Your tools, weighted.** 15 presets run when the tool is detected, and everything they miss is listed
  under **Not checked** rather than counted as a pass.
- **The tree, not only the diff.** `sweep` reads the whole repository for one value written in two files,
  a word that carries a unit, and a lane a waiver claims is quiet.
- **An agent can follow it.** The runbooks are skills, and the MCP server answers the same questions over
  stdio, so the agent that wrote the code can fix it against the same standard.

**In plain words:** SlopBuster is a budget for code quality. It measures the tree you have, records the
number, and refuses a change that spends it down. Where a shape is not enough, it hands you a runbook
whose command stays red until the behaviour is proven.

### Start here

| You are… | Go to |
| --- | --- |
| A developer trying it on a laptop | [Quickstart](#quickstart-60-seconds): three commands, about a minute |
| Adding the gate to CI | [In CI](#in-ci-the-composite-action), or [Integration](docs/integration.md) |
| Asking why a rule fired | [The rules](#the-rules-and-the-tools-you-already-have), or `slopbuster explain SB101` |
| Planning a project's quality work | [The fourteen capabilities](#the-fourteen-capabilities), then [Pipeline](docs/pipeline.md) |
| Giving the runbooks to an agent | [Use it from an agent](#use-it-from-an-agent) |
| Checking a pull request before merge | `slopbuster merge-gate`, in [Integration](docs/integration.md) |

## Contents

- [Quickstart (60 seconds)](#quickstart-60-seconds)
- [How it works](#how-it-works)
- [The fourteen capabilities](#the-fourteen-capabilities)
- [What proves a capability](#what-proves-a-capability)
- [The rules, and the tools you already have](#the-rules-and-the-tools-you-already-have)
- [The tree, not just the diff](#the-tree-not-just-the-diff)
- [Use it from an agent](#use-it-from-an-agent)
- [In CI: the composite Action](#in-ci-the-composite-action)
- [SlopBuster next to the tools you already run](#slopbuster-next-to-the-tools-you-already-run)
- [One real run](#one-real-run)
- [Known limits](#known-limits)
- [FAQ](#faq)
- [Versioning and stability](#versioning-and-stability)
- [Exit codes](#exit-codes)
- [Docs](#docs)
- [Development](#development)
- [Built on other people's formats](#built-on-other-peoples-formats)
- [License](#license)

---

## Quickstart (60 seconds)

Three commands in a repository you already have. No config to write, no clone, no build step.

<p align="center">
  <a href="assets/quickstart-terminal.svg"><img src="assets/quickstart-terminal.svg" alt="Quickstart: init writes the config and the CI workflow, baseline records the score, check prints a pass, and pipeline lists the fourteen capabilities" width="900"/></a>
</p>

**1. Record where you are.** With [Node 22.18](https://nodejs.org/) or newer:

```bash
npx slopbuster init        # config, CI workflow, agent snippet, AGENTS.md
npx slopbuster baseline    # record the score you have today
npx slopbuster check       # run the rules and the adapters
```

`init` writes `slopbuster.config.json`, `.github/workflows/slopbuster.yml` and
`.slopbuster/AGENTS.snippet.md`, and an `AGENTS.md` when the repository has none. It never overwrites a
file that exists. `baseline` writes `slopbuster.baseline.json`, which holds the score and the findings you
have decided to live with.

**2. Read the verdict.** A clean run ends like this:

```text
SlopBuster score  100.0 / 100   floor 90   baseline 100.0

No new findings.

Verdict  PASS
```

A run that regressed names the rule, the file and the cost:

```text
Verdict  FAIL
  SB101: new finding in src/a.ts is not in the ledger. Fix it, or record it deliberately with a reason.
  score 88.4 is below the 90 floor.
```

**3. Pick a capability.** `npx slopbuster pipeline` prints fourteen rows with their state. Open the
runbook for a `missing` one, give it to the agent writing the code, and let the command in it decide when
the work is done.

<details>
<summary><strong>Working from a checkout instead</strong></summary>

A checkout runs as TypeScript with no build step, because Node strips the types. The npm package ships
compiled output, because Node will not strip types inside `node_modules`.

```bash
git clone https://github.com/warsang/SlopBuster.git && cd SlopBuster
node bin/slopbuster.ts check
node bin/slopbuster.ts setup                            # the toolchain the config declares, as a plan
node bin/slopbuster.ts setup --ecosystems node --yes    # install it, then prove it with doctor
```

`init` declares the presets and never installs them, which is how a fresh project gets adapters that
report `marker` with no binary behind them. `setup` closes that gap. It installs only for the ecosystems
you name, never runs `sudo`, and re-reads every adapter at the end, so "installed" is `doctor` evidence.

</details>

---

## How it works

Every command reads the same engine and prints one answer.

```mermaid
flowchart LR
  TREE[the tree] --> ENGINE[engine]
  CONFIG[slopbuster.config.json] --> ENGINE
  BASELINE[slopbuster.baseline.json] --> ENGINE
  ENGINE --> CHECK[check: a score and a verdict]
  ENGINE --> PIPE[pipeline: a state per capability]
  ENGINE --> ASSURE[assurance: a state per deep lane]
  ENGINE --> SWEEP[sweep: candidates, never a gate]
```

| Command | What it settles |
| --- | --- |
| `slopbuster check` | the score, the findings, and the **Not checked** list |
| `slopbuster score` | the number alone, machine readable |
| `slopbuster doctor` | which tools are ready, marker or skipped |
| `slopbuster pipeline` | fourteen capabilities, each with its state |
| `slopbuster assurance` | seven deep lanes, each answered or waived |
| `slopbuster merge-gate` | the pull request's checks, as they reported |
| `slopbuster explain SB301` | why a rule fired, and how to fix it |
| `slopbuster sweep` | shared values, unit-bearing names, lane signals |

Four numbers decide a run.

| Number | Where it lives | What it decides |
| --- | --- | --- |
| score | computed on every run | below the floor fails the run |
| floor | `minScore`, 90 by default | the lowest score a tree may sit at |
| baseline | `slopbuster.baseline.json` | a merge may not lower the recorded score |
| ledger | inside the baseline | a counted finding may shrink, never grow |

Every finding is counted in the ledger, exempted with a written reason, or it fails the run. No comment
silences a rule, because nothing in a comment can be reviewed. `slopbuster baseline --prune` removes the
entries you have paid off.

---

## The fourteen capabilities

Each capability settles one question, and a runbook says how to answer it in your language.

| Capability | The question it settles | What proves it |
| --- | --- | --- |
| planning | was this change argued before it was written, and closed once it is built? | the review protocol, and a record per risky change with its diagram |
| policy | does this project have rules of its own? | a project rule, plus a fixture that must fire on it |
| tooling | do the linters and type checkers run on every change? | a `doctor --require` run over the tools the project uses |
| contract | can the frontend and the backend disagree about a field? | a schema the server owns, and a check that regenerates the client |
| webui | can every flow the interface offers survive a click by something that did not write it? | a browser suite per flow, a recorder, and the flows each change drove |
| ontology | are the domain concepts written down once? | a glossary, branded types, and invariant rules |
| statechart | does a stateful feature have a model? | a machine definition, and tests that walk it |
| properties | is every law the code states true on its whole domain? | a property suite, the domain it quantifies, and a check in the gate |
| fuzz | what happens on hostile input? | a property suite, and a target over the parser |
| mutation | would a wrong line fail a test? | a mutation score above a floor |
| dst | does the system survive a hostile clock? | a harness that owns the clock, the scheduler and the network |
| model | does the lifecycle hold under interleaving? | a model, and a bounded search that finished |
| chaos | what does it do when a dependency vanishes? | a fault-injection suite that removes each one |
| inventory | is every claimed concept checkable? | the ledger pairing each concept with its check |

Seven of them are the deep-risk lanes: mutation, fuzz, properties, model, dst, chaos and inventory.
They answer risks the code already carries. The other seven arrive earlier, while whole families of
defect can still stay out of the code.

A change meets all fourteen between two reviews: one of the design, one of what was built. Every flow the
change adds is then walked in a real browser and recorded once, next to the built diagram. The order, the
loop and its diagrams are in [docs/pipeline.md](docs/pipeline.md#the-loop-around-the-fourteen).

Every capability has a runbook under `skills/`, and [skills/pipeline/SKILL.md](skills/pipeline/SKILL.md)
routes to all fourteen. An agent that installs one skill gets the map. An agent that installs all of them
can take a repository from nothing to a pipeline that proves itself.

---

## What proves a capability

A capability is declared in `slopbuster.config.json` with the artifacts it produces and a command that
fails without them:

```json
{
  "pipeline": {
    "required": ["tooling"],
    "tooling": {
      "evidence": ["eslint.config.mjs", "tsconfig.json"],
      "check": ["node", "bin/slopbuster.ts", "doctor", "--require", "eslint,tsc"]
    },
    "mutation": {
      "debt": "Stryker is not installed yet, and the suite has never been measured against injected faults."
    }
  }
}
```

`check` is an argv array, so the same config behaves the same on every platform. It has to exit non-zero
when the artifact is deleted or stops working. A check that passes with the artifact removed proves
nothing, and it is worse than no check, because people will trust it.

| State | Meaning | Fails a required capability |
| --- | --- | --- |
| missing | no entry in config | yes |
| scaffolded | the artifact exists, and nothing checks it | yes |
| proven | the artifact exists and the check exits 0 | no |
| broken | it was declared and is now gone, or the check failed | yes |
| waived | the capability does not apply, with a written reason | no |
| debt | it applies and the work is not done, with a written reason | yes |

A waiver is a claim about the code. Debt is a note about work you have not done. The tool enforces that
the sentence exists and runs to eight words. A reviewer decides whether it is true.

A mutation run or a model check takes minutes, so it belongs in the nightly job, with `--tier deep`. A
check too slow to run is a check that gets deleted.

---

## The rules, and the tools you already have

24 rules in seven families. `slopbuster rules` lists them, and `slopbuster explain SB301` prints the
reason and the fix.

| Family | Rules | Examples |
| --- | --- | --- |
| Comments | SB101 to SB106 | `// ... existing code ...`, comments that narrate the diff, emoji, a `shortcut:` with no upgrade trigger |
| Dead weight | SB201 to SB203 | empty `catch`, a swallowed promise, an unused dependency |
| Tests | SB302 to SB305 | `.only`, `.skip`, a test with no assertion, `expect(x).toBe(x)` |
| Duplication | SB401, SB402 | the same run of lines in two places, one literal owned by three files |
| Structure | SB501 to SB503 | an oversized file, an oversized function, deep nesting |
| Hygiene | SB301, SB601 to SB604 | any inline suppression, editor artifacts, `.env`, a literal credential |
| Invariants | SB701 | a fact with one declared owner whose copies disagree |

They read six languages out of the box: TypeScript, JavaScript, Python, Go, Rust and shell. Any other
language goes in `dialects`, which gives its files a lexer:

```json
{ "dialects": { ".java": "c-like", ".rb": "hash" } }
```

A tree where nothing is readable fails instead of scoring 100, and skipped files appear under
**Not checked**. [Languages](docs/languages.md) has the reasoning.

An adapter is a command plus a way to read its output, declared in the config. SlopBuster ships 15
presets: ESLint, Biome, `tsc`, `node --test`, Ruff, mypy, `go vet`, clippy, ShellCheck, Semgrep, gitleaks,
actionlint, [desloppify](https://github.com/peteromallet/desloppify) and Specular's findings file. It runs
one only when it detects the tool, so a fresh checkout gets whatever is installed and reports the rest as
skipped.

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
`specular-findings`. An adapter can also read a report file instead of running a command, which is how a
tool too heavy for a push still counts. [Checks and adapters](docs/gates.md) has the rest.

---

## The tree, not just the diff

`check` scores the change. `slopbuster sweep` reads the tree the change landed in, because that is where
the same word already means something else:

```text
sweep  53 code file(s) · 165 ontology candidate(s) · 7 lanes

literals  a value written in two files with no invariant owning it
  'zero-tolerance'    7 file(s)  src/core/score.ts:21, src/core/types.ts:23
names  a word that carries a unit or a closed set, used in two files
  timeoutMs          9 file(s)  src/cli/commands.ts:427, src/cli/scaffold.ts:23
lanes  the signal each risk lane can see in the tree
  dst        waived      2 file(s)  src/core/engine.ts:198, src/core/exec.ts:73
```

The sample is abridged, and a snapshot: counts and line numbers move with the tree, so run it for your
own. Every row is a question, so the command always exits 0. A row gets an owner, an invariant, or one
sentence saying why it is not a concept. A waived lane that the tree still signals gets re-read, because
the risk may have arrived after the waiver. [The sweep](docs/sweep.md) has the rest.

---

## Use it from an agent

The runbooks are skills. Each one states the question, the artifact, the two tracks and the command that
fails until the work is done.

```bash
mkdir -p .claude/skills
cp -r /path/to/SlopBuster/skills/pipeline .claude/skills/
cp -r /path/to/SlopBuster/skills/pipeline-contract .claude/skills/   # one runbook per capability you need
```

| Skill | When an agent reads it |
| --- | --- |
| `skills/pipeline/` | before touching a project's quality setup: the fourteen, their order, the states |
| `skills/pipeline-*` | one capability at a time, from plan to a check command that passes |
| `skills/assurance/` | a deep lane is claimed and the evidence needs checking |
| `skills/pipeline-bugclass/` | a check or an incident found one bug, and the rest of the class is out there |
| `skills/slopbuster/` | a run is red and the agent has to fix the code rather than the report |

Any agent that reads `SKILL.md` files can use them. Hermes takes the repository as a tap:

```bash
hermes skills tap add warsang/SlopBuster
```

`bin/slopbuster-mcp.ts` speaks JSON-RPC over stdio and runs the same engine as the CLI, with nothing to
install beyond the checkout. The repository ships `.mcp.json`, so a client that reads that file finds the
server already pointed here.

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

Installed from npm, the server starts as `npx slopbuster-mcp`, and it is listed in the official MCP
registry as `io.github.warsang/slopbuster`. The release workflow publishes that entry with
`mcp-publisher` over the workflow's OIDC identity, so no token is stored.

| Tool | Answers |
| --- | --- |
| `slop_pipeline` | which of the fourteen are proven, scaffolded, missing or carried as debt |
| `slop_check` | the full run: verdict, score, findings grouped by rule with the fix for each |
| `slop_score` | one line with the score and the verdict, built-in rules only |
| `slop_rules` | every rule with its class, weight and severity |
| `slop_explain` | what one rule detects, why, and how to fix it |
| `slop_assurance` | the seven risk lanes and which of them are answered |

A call and its answer:

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"slop_score","arguments":{}}}
```

```text
score 93.5 / 100 · verdict fail · floor 90 · baseline none
```

---

## In CI: the composite Action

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
repository that wants the ESLint and tsc adapters to report instead of `skip` still runs `npm ci` first,
or pins the published package with `npx slopbuster check`.

[Integration](docs/integration.md) has the workflow `init` writes, the SARIF upload, the pull-request
comment, and `merge-gate`.

---

## SlopBuster next to the tools you already run

A linter reports the shape it knows. An LLM review pass reads for the behaviour, and answers differently
on every run. SlopBuster holds the number and the proof, and it calls the linters rather than replacing
them.

| | SlopBuster | A linter | An LLM review pass |
| --- | :---: | :---: | :---: |
| One number a merge may not lower | yes | no | no |
| The tools you already run, in one report | yes | one tool at a time | no |
| A runbook per capability, kept in the repository | yes | no | no |
| A check that fails when its artifact is deleted | yes | no | no |
| The same answer twice | yes | yes | no |
| A judgement about whether the code is good | no, it points at a shape | no | yes |

---

## One real run

The rules alone, over a mature tree of about 2,300 TypeScript and Python files. That tree already had its
own lint policy, a comment ban, a suppression ledger and a code-health floor, so this is what a second
opinion looks like:

```text
2315 files in scope · 6.4s · 586 findings · score 50.9 · FAIL
263 error · 82 warning · 241 info
```

| Cluster | n | What the code actually showed |
| --- | --- | --- |
| empty catch | 186 | true positives: `except Exception: pass`, and `} catch {}` beside an audit-log write |
| oversized file | 93 | true: the largest route module is over 3,000 lines |
| assertion-free test | 49 | false: the suite wraps `it()` in a `property()` helper |
| literal secret | 35 | true by the rule, every one a deliberate development fallback |
| leftover clusters | 223 | mixed line endings, banner comments, inline suppressions, unused dependencies |

About 15% was noise, concentrated in three rules for structural reasons. None of the 586 was a bug: the
"hardcoded secret" was a fallback that throws outside development, and the "leaked" credentials were a
scanner's own expected-output fixtures.

That result is the argument for the fourteen capabilities. Rules describe the shape of code, and code can
have the wrong shape and still work. The empty catch beside the audit-log write becomes convincing when a
chaos run removes the audit service and shows what the caller receives.

---

## Known limits

Written down from the run above, so you can calibrate before you trust a number.

- Test helpers hide assertions from SB303. A suite that wraps `it()` in its own helper, or asserts inside
  a property generator, produces false positives. Expect them wherever a custom runner exists.
- SB203 reads the manifest only. A command-line tool in `devDependencies` is never imported, so it reports
  as unused. A type-only import looks the same.
- SB101 can mistake prose for a placeholder. A comment that contains an ellipsis while explaining
  something reads to the rule like a stub.
- A credential rule fires on a scanner's fixtures. A project that keeps expected scanner output as test
  data trips the rule on its own test data, and no pattern tuning settles that.
- Vendored code is scored. Add someone else's assets to `ignore` (`public/`, `vendor/`, `third_party/`),
  or part of the score is about code nobody can fix.
- Line-ending findings are noise on Windows. With `core.autocrlf` on, they describe the checkout.
- `doctor` separates `ready` from `marker`. `marker` means the config exists and the binary does not, so
  that check skips and appears under **Not checked**.
- The rules read six languages. Anything else is a blind spot until you declare it under `dialects`.
- The pipeline layer checks that a capability is declared and that its command exits 0. It cannot judge
  whether the artifact is any good: a bad contract schema still passes if the client is generated from it.
- `sweep` proposes and never decides, so its rows are questions and its exit code is always 0.

---

<a id="faq"></a>

<details open>
<summary><strong>FAQ</strong></summary>

**Is SlopBuster a linter?**
No. It runs the linters you have, adds 24 rules of its own, and turns both into one score with a floor and
a recorded baseline. Each linter stays the source of truth for its own findings.

**Does a run need the network?**
No. A gate must run offline, and `check` never writes to the network. Adapters invoke the tools you
installed, and nothing is uploaded. `merge-gate` is the one command that reads GitHub, because that is
where the checks reported.

**Does it replace tests?**
No. A test suite is one of the things it measures, and `node --test` is a preset. The deep lanes ask the
questions a suite answers only when somebody wrote the right case.

**Why a baseline instead of a clean run?**
Because a gate that fails on day one gets disabled. `baseline` records the debt you have and the ratchet
stops it growing. `slopbuster baseline --prune` removes the entries you paid off.

**Do I have to adopt all fourteen capabilities?**
No. Declare the ones your project needs in `pipeline.required` and waive the rest in one sentence.
`pipeline` prints every row either way, so the ones you skipped stay visible.

**Which languages are read?**
TypeScript, JavaScript, Python, Go, Rust and shell. Any other language goes in `dialects`. A tree where
nothing is readable fails instead of scoring 100.

**Can an agent run it on its own?**
Yes. The MCP server and the runbooks are in the repository, and the runbook for each capability names the
command that decides when the work is done.

**Why is the score 100 on a tree I know is bad?**
A configured run scores what the rules and the detected adapters can see. Read the **Not checked** list
first: an adapter that is not installed is a blind spot, and `slopbuster setup` is what closes it.

</details>

---

## Versioning and stability

Rule ids are never reused, so `SB101` keeps its meaning. The config schema is published as
`slopbuster/config-schema`, which an editor autocompletes from, and the baseline carries `version: 1`.

Before 1.0, a minor release may change a flag or add a file a publish carries, and the release notes say
what moved. The MCP tool names, the six capability states and the rule ids are the compatibility surface
that changes only with a reason in the notes.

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
| [Pipeline](docs/pipeline.md) | the fourteen capabilities, the six states, and the order to adopt them |
| [Deep assurance](docs/assurance.md) | the seven risk lanes and what each needs from an agent |
| [The sweep](docs/sweep.md) | the corpus-wide candidates, the lane signals, and when each runs |
| [Rules](docs/rules.md) | every rule, its reason, its options, and what is not checked |
| [Scoring](docs/scoring.md) | the arithmetic behind the score and the verdict |
| [Checks and adapters](docs/gates.md) | adapters, parse modes, artifact sources and floors |
| [Languages](docs/languages.md) | which languages are read, and how to declare another |
| [Principles](docs/principles.md) | the thirteen rules the design follows, and where each came from |
| [Integration](docs/integration.md) | CI, hooks, agents, monorepos |
| [Upstreams](docs/upstreams.md) | what is vendored, from which commit, and why the files are copied |
| [Releasing](docs/releasing.md) | the two version files, what a publish ships, and what triggers the registry |
| [skills/](skills/) | the runbooks, one per capability, and the skills that map them |

## Development

```bash
node --test "test/**/*.test.ts"   # rules, baseline states, pipeline, CLI, MCP
npm run build                     # dist/, the shape the npm package ships
node bin/slopbuster.ts check      # this repository, on itself
node bin/slopbuster.ts pipeline   # this repository's own capabilities
```

This repository runs its own check on itself, with one recorded exemption: the file that defines the
detectors contains the phrases they look for. It declares three of its own: `tooling`, `statechart` and
`properties`, each with the command that proves it.
[CONTRIBUTING.md](CONTRIBUTING.md) has the workflow, and [AGENTS.md](AGENTS.md) binds the agents that work
here.

## Built on other people's formats

Three projects are consumed rather than reimplemented, each for a format it defines, each vendored byte
for byte at a pinned commit: ponytail (MIT) for the `shortcut: <ceiling>, <trigger>` marker in SB104,
Specular (Apache-2.0) for the `spec/findings.json` schema, and elephant-goldfish-model (Apache-2.0) for
the design-review protocol the planning runbook uses.

```bash
slopbuster upstream   # fails on a hash mismatch, an unlisted file, or a wiring that vanished
```

[Upstreams](docs/upstreams.md) has the pins. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) has the
licences.

## License

MIT.

Built by [Merovea](https://cyber.merovea.tech).

---

<p align="center">
  <sub>MIT · 24 rules · fourteen capability runbooks · <code>npx slopbuster check</code><br/>
  The docs live in <a href="docs/">docs/</a>, the runbooks in <a href="skills/">skills/</a>.</sub>
</p>
