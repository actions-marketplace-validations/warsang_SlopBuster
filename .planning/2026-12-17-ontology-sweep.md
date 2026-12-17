# The corpus sweep: ontology candidates and lane coverage at set-up and per change

## Why

The pipeline layer says what a capability must prove and how to declare it. It says nothing about
*where the work comes from*. An agent adopting the ontology lane is told to name the concepts it would
correct a new colleague about, and nothing makes it read the code first; an agent reviewing a change is
told to answer the lanes, and nothing makes it notice that the change introduced a clock read to a lane
that was waived.

Three gaps, one shape: the decisions exist, and the evidence that should drive them is already in the
tree.

## EGM pass

**Not an independent review.** No subagent dispatch exists in this session, so the five phases ran in
the same context as the design work. Per `vendor/elephant-goldfish-model/skills/egm-review/SKILL.md`
and `AGENTS.md`, that is `not run` as a Goldfish review, and it is recorded here rather than presented
as one.

- **Blocker, report nobody reads.** A sweep only changes behaviour if it lands where agents already
  look: the `AGENT_SNIPPET` that `slopbuster init` installs into a project's `AGENTS.md`, and the
  runbooks. Both are in scope.
- **Blocker, precision.** Repeated literals in a real tree are dominated by `'utf8'` and paths. Rows are
  questions with `file:line`, never findings, and the command always exits 0.
- **Major, units are not mechanical.** `amount: number` in four files is a question, not a verdict. The
  runbook requires the user to answer domain questions, one at a time.
- **Major, two authorities.** `slopbuster assurance` owns lane states. The sweep annotates that state
  with code evidence and never writes the ledger.
- **Major, loop drift.** `AGENTS.md`, `README.md` and `docs/pipeline.md` describe the loop. A new step
  is named in all three or the docs disagree with the tool.
- **Nit, dead string.** `src/core/assurance.ts` builds a `DRIFT_NOTE` about waived lanes going stale and
  discards it with `void DRIFT_NOTE`. `slopbuster assurance` prints it instead.

## Ponytail pass

- **Cut**: magic-number and unit inference on bare numerics. No unit knowledge, worst precision.
- **Cut**: `slop_sweep` on the MCP server. The CLI plus the installed snippet reach agents in both
  harnesses.
- **Cut**: a `sweep` block in the config. Ignore and test patterns already exist.
- **Cut**: git-diff awareness. The sweep is cheap and idempotent; the runbook scopes the answers to the
  diff, because a value new in this change usually already exists elsewhere in the tree.
- **Kept**: the drift note, one line of output, and the sentence the third ask is about.

## Diagram

Drawn before the code and validated by the user, who answered **Build as planned** — new sweep module,
CLI command, runbook and doc wiring, drift-note fix, tests.

```mermaid
flowchart TD
  subgraph tree[the tree]
    A[src/**/*] --> L["scanSource(): string segments + masked code"]
    T[slopbuster.config.json] --> I[declared invariants<br/>owner + copies + pattern]
    T --> S[assurance ledger + pipeline states]
  end

  L --> SW{{slopbuster sweep}}
  I --> SW
  S --> SW

  SW --> ON["ontology candidates<br/>shared literal with no owner,<br/>unit-bearing name in 2+ files"]
  SW --> LN["lane signals<br/>clock, parser, decision sites,<br/>dependency, durable write, registry"]

  ON --> Q["questions, not findings<br/>exit 0 · file:line evidence"]
  LN --> Q
  Q --> AG[the agent answers, and asks<br/>the user for domain facts]

  AG -->|a concept and its unit| CF["ontology/concepts.ts<br/>brand or lint rule"]
  AG -->|a fact with one owner| IV["invariants: owner + copies<br/>SB701 fails on drift"]
  AG -->|a lane whose risk arrived| AS["assurance: evidence, debt,<br/>or a sharper waiver"]
  AG -->|nothing, with a reason| NO[recorded as not a concept]

  CF --> PR{{slopbuster pipeline · proven}}
  IV --> CK{{slopbuster check · SB701 green}}
  AS --> PR
```

Two moments, and only two:

```mermaid
flowchart LR
  subgraph setup[once, at set-up]
    H1[adopt] --> H2[slopbuster sweep] --> H3["one question per concept<br/>that needs domain knowledge"] --> H4[ontology, invariants and lanes declared]
  end
  subgraph change[every risky change]
    C1[the code] --> C2[slopbuster sweep] --> C3["new concept? new owner?<br/>unified value for the gap?"] --> C4[the rule lands with the change] --> C5[pipeline · check · EGM · Specular]
  end
  H4 --> C1
```

## Boundary

The sweep proposes; it cannot decide. A candidate can be a protocol word that means the same thing
everywhere, and a lane signal can be a clock read that has nothing to do with time behaviour. Both are
answered in the config or dismissed in the report, which is why the command is not a gate.

## Closing

Built, verified, and closed with the second review pass. The command ships as `slopbuster sweep`, and the
two moments it exists for are set-up and every change.

```mermaid
flowchart TD
  subgraph read[one walk, the same one the gate uses]
    W[gatherFiles] --> S[scanSource per file]
  end
  S --> CAND[src/core/sweep.ts<br/>shared literals · unit names]
  S --> LANE[lane probes<br/>dst · fuzz · mutation · model · chaos · inventory]
  CFG[slopbuster.config.json<br/>invariants + assurance lanes] --> CAND
  CFG --> LANE
  CAND --> REP[src/report/sweep.ts<br/>text and json]
  LANE --> REP
  REP --> CLI[runSweep · exit 0]
  CLI --> RUNBOOK[skills/pipeline-ontology<br/>skills/assurance<br/>skills/pipeline-bugclass]
  RUNBOOK --> CFG2[a concept, an invariant,<br/>a sharper waiver, or a class gate]
  CFG2 --> GATE[slopbuster pipeline · slopbuster check]
```

What the loop changed in the built change:

| Pass | Finding | Outcome |
| --- | --- | --- |
| EGM 1 | the sweep only mattered if it reached the installed `AGENT_SNIPPET` and the runbooks | rules 7 and 8 added to the snippet; three runbooks rewritten |
| EGM 1 | precision: literals in real trees are dominated by imports and primitives | import-line, module-path, primitive and prose filters; a `refunded` survivor test |
| EGM 2 | `commands.ts` crossed the 600-line rule (SB501) | rendering moved to `src/report/sweep.ts` |
| Specular CR-1 | an empty list left two blank lines before the lanes section | fixed, with a regression test |
| Specular CR-2 | the class runbook named `pipeline-mutation`, which is not a skill | corrected to `assurance-mutation` |
| Specular CR-3 | a missing lane with no signal printed no question | the question prints for every missing lane |
| Specular CR-4 | the documented samples quoted 152 candidates over 51 files after 155 over 52 | refreshed against a live run |
| EGM 2 | two docs claimed `chaos` counts sockets, which no probe does | claims corrected to the probes |

The Specular reproduction ran against `spec/findings.json` and turned the gate red on two errors, which is
what the adapter is for. The artifact was not retained: after the fixes it holds no open finding, and a
resolved-only artifact would report a pass that never happened. `slopbuster check --tier deep` is green
with the adapter reported under **Not checked**, as it was before.

Both review passes ran in this context, so neither is an independent Goldfish review, and this record says
so rather than claiming one.

## EGM pass 2, after the merge

Run on the merged tree (`1603fb1`) with the change shipped, which is the only state in which a review sees
what a reader will. **Still not an independent Goldfish review**: no subagent dispatch exists in this
session, so the five phases ran in the working context and this says so.

Findings, each with the reproduction that produced it:

| Id | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| F1 | Blocker | `sweep --format sarif` prints the text report and exits 0. The flag promises a SARIF document and silently produces something else. | `node bin/slopbuster.ts sweep --format sarif` |
| F2 | Blocker | unit names are counted from `import { amount } from './money'` lines, so one owner plus two importers reads as "a unit-bearing name used in three files". The candidate says a fact is unowned when it is already unified, and dilutes the rows that are real. | fixture with `money.ts` defining `amount` and two files importing it |
| F3 | Major | a file over 4 MB is never read, and the header still counts it: `2 code file(s)` while one contributed nothing. The sweep is silent about a blind spot it knows about. | 6.5 MB fixture reporting `2 code file(s)` and 0 candidates |
| F4 | Major | `docs/sweep.md` and `docs/pipeline.md` do not name the 4 MB cap, so the documented blind spots are an incomplete list. | reading the boundary section |
| F5 | Major, unresolved | `slopbuster sweep` is not on the MCP server, so an agent in an MCP-only harness is told by the runbooks to run a command it cannot reach. | `src/mcp/tools.ts` has no `slop_sweep`; `skills/pipeline-ontology` tells the agent to run it |
| F6 | Nit | `--write` is accepted and ignored, like `pipeline` does. Left alone for symmetry; recorded rather than fixed. | `runSweep` has no write branch |

Checks that passed, so they are not findings: `ignore` is honoured, CRLF files report the right line
numbers, an empty tree reports 0 files and exits 0, a name inside a string or a comment is not counted, and
the lane tables in the two runbooks match the probes in `src/core/sweep.ts`.

F5 is the scope decision this change already made: the MCP tool was cut, deliberately, when the shape was
agreed. It is recorded here as unresolved rather than quietly fixed, with its trigger: the first agent
harness that drives SlopBuster only over MCP, or the first user who asks for the sweep behind the server.

### What the second pass changed

| Id | Fix |
| --- | --- |
| F1 | `runSweep` refuses a format it cannot produce, as a usage error naming `text` and `json`: `--format sarif` now exits 2 instead of printing text with a zero exit. |
| F2 | unit names are no longer counted on import lines, so one owner plus its importers is not a candidate. The filter covers `import ... from '...'`, `require(...)`, `from module import name`, `import module` and `use path::name`, because a rule that only knows JavaScript is a rule that lies in Python. |
| F7 | found while fixing F2 and not by the original pass: the filter was JavaScript-shaped, so Python and Rust imports still counted as uses. Reproduction: `from app.money import amount` in two files reported `amount` as used in three. |
| F3 | files over 4 MB are named (`not read  1 file(s) over 4 MB`) in the text report and listed under `unread` in JSON, instead of counting as scanned. `MAX_SCANNED_BYTES` moved to one exported constant so the sweep and the rules cannot drift apart. |
| F4 | both pages that claimed a boundary now name the 4 MB cap, and the import rule with the shape it cannot see: a parenthesised import list spread over lines. |
| F5 | left unresolved, deliberately, with its trigger recorded above. It is a scope decision, not an oversight. |

The sample-drift finding from the first pass came back during this pass, which is the honest answer to how
it was fixed the first time: chasing the counts does not work, because every source edit moves them. Both
samples are now labelled as snapshots of a real run whose numbers move with the tree, so the claim stays
true as the tree changes.

Verified after the fixes: 326 tests, eslint, tsc, build, `slopbuster check` 100.0 PASS, upstream clean.
