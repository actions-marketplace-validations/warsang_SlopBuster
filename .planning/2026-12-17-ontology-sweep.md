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
