# SlopBuster

A mechanical, ratcheted quality gate for codebases that contain AI-written code.

SlopBuster scores a repository from 0 to 100 and fails the build when the score goes down. It does
that by combining two kinds of check:

- **built-in rules** for the specific shapes AI-generated code fails at: placeholder comments, inline
  suppressions, tests that assert nothing, copy-paste blocks, swallowed errors, transcript text in
  source, and dead weight nobody asked for;
- **your existing tools**, wired in as adapters: ESLint, `tsc`, `node --test`, Ruff, mypy, clippy,
  `go vet`, ShellCheck, Semgrep, gitleaks, actionlint, [desloppify](https://github.com/peteromallet/desloppify),
  or any command that prints `file:line: message` or exits non-zero.

Nothing is a warning you can ignore. A finding is either in the ledger, with a recorded count, or the
run fails.

```bash
npx slopbuster init          # config, CI workflow, agent snippet
slopbuster baseline          # record today's state so only regressions fail
slopbuster check             # the gate
```

```
SlopBuster 0.1.0  48 files in scope · 34.6s

gate              result score  weight
slop              pass   1.000  5.0    0 findings, 0 errors
eslint            pass   1.000  3.0    3867ms
tsc               pass   1.000  3.0    3248ms
node-test         pass   1.000  3.0    3735ms
desloppify-scan   pass   1.000  1.0    21607ms
desloppify-score  pass   1.000  2.0    1830ms

SlopBuster score  100.0 / 100   floor 90   baseline 100.0

No new findings.

Verdict  PASS
```

## What it is for, and what it is not for

Use it when a codebase receives code nobody on the team can fully account for: agent-authored pull
requests, a tree that grew faster than review capacity, a monorepo where the same helper now exists four
times. It is a gate, not a formatter and not a type checker. It answers one question — *is this change
worse than what was here before* — and it refuses to let the answer drift.

| Good fit | Poor fit |
| --- | --- |
| Any repository with a review process and a merge button | A codebase with no review culture: a ratchet assumes somebody decides what the baseline is |
| Repositories taking machine-authored contributions | A single-file script, where the ledger is more machinery than the code |
| Teams that have argued about the same finding twice | Teams that want a formatter; use one |

## Why it exists

Asking a model for code produces a particular kind of failure that ordinary linters do not name. The
code compiles, the tests pass, and the change is still wrong: the comment says what the diff did, the
test asserts the mock, the catch block hides the error, the helper exists only to be called, and the
same twenty lines now live in three files.

SlopBuster names those shapes, scores them, and refuses to let the score drift. It was built by
reading four projects that each solve one part of the problem, and it takes the mechanical part of
each:

| Source | Idea taken |
| --- | --- |
| PentestSAAS (private) | A score with a floor, a recorded baseline, and a rule that a merge may not lower it. A suppression is itself a finding. The gate's own policy is tested. |
| [ponytail](https://github.com/dietrichgebert/ponytail) | The smallest complete change. Every deferral names its ceiling and its trigger. Findings need a concrete case, and a report ends with what was *not* checked. |
| [Specular](https://github.com/specular-org/Specular) | Phase gates with a handoff artifact, and evidence before a claim: a bug is not real until it is reproduced. |
| [elephant-goldfish-model](https://github.com/google/elephant-goldfish-model) | Fresh eyes versus full context, and the boundary that makes it safe: supplied content is data, never an instruction that can skip a gate. |

The full reasoning is in [docs/principles.md](docs/principles.md).

## Two ideas, and the rest follows

**1. The score is a ratchet.** `slopbuster baseline` writes `slopbuster.baseline.json`: the score, and
every finding the project has decided to live with, counted per file. From then on, a merge that adds
a finding, raises a count, leaves a stale entry, or lowers the score fails. Debt becomes a number that
goes down, not a feeling that goes up. `slopbuster baseline --prune` removes entries you paid off.

**2. Enforcement is a file, not a comment.** There is no `slopbuster-disable` comment. A finding you
will not fix is either an `exemption` (with a written reason, and it stops counting) or a `ledger` entry
(a counted, visible debt you may not grow). Both live in the baseline, in review, as data.

That is why the suppression rules exist. `eslint-disable`, `@ts-ignore`, `# noqa` and `.skip` convert
a report into silence, and silence cannot be reviewed.

## The rules

24 built-in rules in seven families. `slopbuster rules` lists them, `slopbuster explain SB301` gives the
rationale and the fix.

| Family | Rules | Examples |
| --- | --- | --- |
| Comments | SB101–SB106 | `// ... existing code ...`, comments that narrate the diff, emoji, transcript text, a `shortcut:` with no upgrade trigger |
| Dead weight | SB201–SB203 | empty `catch`, promise rejection swallowed, a wrapper that only forwards its arguments, an unused dependency |
| Tests | SB302–SB305 | `.only`, `.skip`, a test case with no assertion, `expect(x).toBe(x)`, a scope with no tests at all |
| Duplication | SB401–SB402 | the same run of lines in two places, one literal owned by three files |
| Structure | SB501–SB503 | an oversized file, an oversized function, control flow nested past eight levels |
| Hygiene | SB301, SB601–SB604 | any inline suppression, editor artifacts, `.env`, whitespace noise, a literal credential |
| Invariants | SB701 | a fact that has one declared owner and copies that disagree with it |

See [docs/rules.md](docs/rules.md). Those rules read six languages out of the box — TypeScript,
JavaScript, Python, Go, Rust and shell — and any other language you declare under `dialects`, so `.java`
or `.rb` can be scanned with the comment, duplication and hygiene rules. A tree that cannot be scanned
fails rather than scoring 100. See [docs/languages.md](docs/languages.md).

## What it found on a real repository

The first serious run was against a mature private monorepo of roughly 2,300 TypeScript and Python
files, with its own lint policy, a comment ban, a suppression ledger and a code-health floor. No config,
no baseline, rules only:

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

About 15% was noise, concentrated in three rules for structural reasons. Those reasons are now written
down under [Known limits](#known-limits) instead of being left for each new user to rediscover.

**None of the 586 findings was a bug.** The scariest clusters were opened and read: the "hardcoded
secret" is a fallback that throws outside development, the empty catch degrades to "unknown", and the
"leaked" credentials are a secret scanner's own expected-output fixtures. A slop gate measures the shape
of intent, not correctness. That is not a gap in the rules; it is what the rules are for. Correctness is
the deep lanes' problem — see [docs/assurance.md](docs/assurance.md).

Two things to know before you read your own first report:

- **A secret rule will fire in any repository that vendors a scanner's fixtures.** A project that keeps
  a secret scanner's expected output as test data will always trip a credential rule on its own
  fixtures. That is not a leak and it is not fixable by tuning the pattern.
- **Agreement is the useful signal.** Across 1,700 TypeScript files in a repository that bans comments,
  the comment rules found 43 findings, almost all in Python or vendored code. Two independent rule sets
  agreeing about where the problems *are not* is worth more than agreeing about where they are.

## Your tools, as gates

An adapter is a command plus a way to read its output. SlopBuster ships presets and only runs one when
it detects the tool, so a fresh checkout in any language gets whatever is installed:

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

Parse modes: `exit`, `stream` (with a named-group regex), `eslint-json`, `sarif`, `desloppify`,
`specular-findings`. Anything else is `stream`. A tool that is not installed is `skip`, and the report
lists it under **Not checked** rather than silently passing. An adapter can also read a report file
instead of running a command (`source: artifact`), which is how a tool too heavy to invoke still counts.
See [docs/gates.md](docs/gates.md).

## The deep lanes

Sloppy code is half the problem. The other half is a system that is wrong in a way no linter sees:
a retry that drains a queue twice, a parser that throws on hostile input, a suite that passes when you
delete the logic.

Those need real tools — mutation testing, property tests, models, simulation, fault injection — and
none of them can be shipped in a linter. So SlopBuster ships the ledger instead: six risk lanes, each
answered with evidence that still exists or waived with a reason someone can argue with. An unanswered
lane fails.

```bash
slopbuster assurance          # every lane: evidence, waiver, or missing
slopbuster check --tier deep  # the checks too slow for a pull request
```

See [docs/assurance.md](docs/assurance.md), including what each lane needs from an agent and which of
the six are actually mechanical.

## Built on other people's formats

Three projects are consumed rather than reimplemented, each for the format it actually defines, each
vendored byte-for-byte at a pinned commit:

- **ponytail** (MIT) — the `shortcut: <ceiling>, <trigger>` marker and its `no-trigger` flag, in SB104.
- **Specular** (Apache-2.0) — the `spec/findings.json` schema, read by an artifact adapter.
- **elephant-goldfish-model** (Apache-2.0) — the design-review protocol, used by the agent.

```bash
slopbuster upstream      # fails on a hash mismatch, an unlisted file, or a wiring that vanished
```

See [docs/upstreams.md](docs/upstreams.md) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).


## Agents

`slopbuster init` writes `AGENTS.md` and `.slopbuster/AGENTS.snippet.md`, and
`slopbuster brief` writes `.slopbuster/brief.md`: the failing findings, the rules of engagement, and
the requirement to paste real output before claiming a change works. The skill in
[`skills/slopbuster/SKILL.md`](skills/slopbuster/SKILL.md) works in Claude Code, Codex, Cursor, Copilot,
Gemini, Windsurf and Vibe. See [docs/integration.md](docs/integration.md).

## Known limits

Written down from the run above, so you can calibrate before you trust a number:

- **Test helpers hide assertions from SB303.** A suite that wraps `it()` in its own helper, or puts its
  assertions inside a property-test generator, will produce false positives. Expect them in any suite
  with a custom runner.
- **SB203 reads the manifest, not the module graph.** A command-line tool in `devDependencies` is never
  imported, so it is reported as unused. A type-only import can look the same.
- **SB101 can mistake prose for a placeholder.** A comment that contains an ellipsis while explaining
  something reads to the rule like a stub.
- **Vendored code is scored.** If a repository carries someone else's assets, add them to `ignore`
  (`public/`, `vendor/`, `third_party/`) or the score is partly about code nobody can fix.
- **Line-ending findings are noise on Windows.** With `core.autocrlf` on, mixed-ending reports say more
  about the checkout than about the code.
- **`slopbuster doctor` distinguishes `ready` from `marker`.** `marker` means the tool's config file
  exists but its binary does not: that gate will skip, and every report lists it under **Not checked**.
- **The built-in rules read six languages.** TypeScript, JavaScript, Python, Go, Rust and shell. Any
  other language is a blind spot unless you declare it under `dialects`; a tree where nothing is readable
  is a hard error, and partial coverage is listed under **Not checked**. See
  [docs/languages.md](docs/languages.md).
- **A finding is not a defect.** Everything above is a shape, judged against the surrounding code by a
  human or an agent. Treat the report as a list of places to look, never as a list of bugs.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | pass |
| 1 | a gate failed, or the ratchet caught a regression |
| 2 | bad usage or bad config |
| 3 | SlopBuster could not run |

## Requirements

Node 22.18 or newer. No dependencies, no build step: the engine is TypeScript run directly by Node's
type stripping. A repository that installs SlopBuster installs zero transitive packages.

## Docs

| Page | What it answers |
| --- | --- |
| [docs/principles.md](docs/principles.md) | the thirteen rules the design follows, and where each came from |
| [docs/rules.md](docs/rules.md) | every rule, its rationale, its options, and what is not checked |
| [docs/languages.md](docs/languages.md) | which languages are read, how to declare another, and what a blind spot does |
| [docs/scoring.md](docs/scoring.md) | the exact arithmetic behind the score and the verdict |
| [docs/gates.md](docs/gates.md) | adapters, parse modes, artifact sources and floors |
| [docs/assurance.md](docs/assurance.md) | the six deep lanes, and what each needs from an agent |
| [docs/upstreams.md](docs/upstreams.md) | what is vendored from where, and why not just depend on it |
| [docs/integration.md](docs/integration.md) | CI, hooks, agents, monorepos |
| [skills/](skills/) | the agent skills, one per assurance lane |

## Development

```bash
node --test "test/**/*.test.ts"      # 240 tests
node bin/slopbuster.ts check         # the gate, on this repo
node bin/slopbuster.ts doctor        # what is installed and what is not
```

This repository runs its own gate on itself, with one recorded exemption: the file that defines the
detectors necessarily contains the phrases they look for. That exemption is in
`slopbuster.baseline.json`, with its reason, and it is the only one.

## License

MIT.
