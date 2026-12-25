# Formal verification coverage for the pipeline machine and the assurance lanes

## Why

SlopBuster makes two kinds of decision about a repository, and both are state machines:

- a pipeline capability is classified into one of six states (`docs/pipeline.md`, "Six states, and only
  one of them counts");
- an assurance lane is classified into evidence, debt, waived or missing (`docs/assurance.md`, "Answering
  a lane").

Both machines are documented as pictures and checked by examples. `docs/pipeline.md` calls the six states
"one machine" and draws ten arrows; nothing in the tree owns that machine or walks it.
`src/core/pipeline.ts` classifies one capability at a time and `test/pipeline.test.ts` asserts six
scenarios. `src/core/assurance.ts` sorts lanes into four buckets and `test/assurance.test.ts` asserts ten
scenarios. Neither is exhaustive over its own input space, and neither input space is large: the
classifier takes an entry, a required flag, a run flag and an exec outcome; the lane classifier takes a
lane entry, an evidence existence per path, and the adapter list. Both are pure functions over a finite
grid.

So the gap is not "this project has no formal methods"; it is narrower and more embarrassing: this project
tells other projects to model their stateful features (`pipeline-statechart`), to bound-search their
lifecycles (`pipeline-model`), and to pair every concept with a check (`pipeline-inventory`), while its own
two machines are asserted by example and its own `model` lane is waived with the sentence "The tool holds
no durable state … there is no lifecycle to model". The classifier is that lifecycle. It has a state space
of six states, thirteen subjects and eighteen cells, and nobody has enumerated it.

## What exists today, measured

| Claim | Where it is enforced | Coverage |
| --- | --- | --- |
| the six pipeline states | `src/core/pipeline.ts:166` `classifyCapability` | 6 hand-picked rows in `test/pipeline.test.ts` |
| the ten documented arrows | `docs/pipeline.md` diagram | nothing; docs are not read by any check |
| a lane is waived, debt, evidence or missing, never two | `src/core/assurance.ts:63` parse guard | one example per rejection |
| a satisfied lane's evidence exists | `src/core/assurance.ts:170` | example-based, and the bucket is not changed when it fails |
| the ratchet only turns one way | `src/core/baseline.ts:196` | new/grown/stale/score/floor scenarios |
| scoring stays in bounds | `src/core/score.ts` | two bounds tests |

`slopbuster.config.json` declares one required capability (`tooling`) and answers the `model` lane with a
waiver. The repository has no statechart capability declared, no exhaustive test, and no property test
beyond `test/hostile-input.test.ts`.

## EGM pass

**Not an independent review.** No subagent dispatch exists in this session, so the five phases ran in the
same context as the design work. Per `vendor/elephant-goldfish-model/skills/egm-review/SKILL.md` and
`AGENTS.md`, that is `not run` as a Goldfish review, and it is recorded here rather than presented as one.

- **Blocker, the word "formal".** Six states and sixteen cells can be enumerated, so a bounded exhaustive
  proof is honest here. Calling an enumeration over a finite grid a "proof" of the *scanned tree* would
  not be: the grid proves the classifier is total and that its invariants hold on every cell, and it says
  nothing about the repository the classifier reads. `docs/` must state that boundary, not imply TLA+
  grade coverage.
- **Blocker, the seam.** `classifyCapability` and `evaluateAssurance` call `existsSync` directly
  (`src/core/pipeline.ts:196`, `src/core/assurance.ts:171`), so today the input space is not enumerable
  without writing a temporary tree per cell. The change is one injected predicate with the current
  behaviour as its default: without it the verification is either slow or fake.
- **Blocker, drift is already real.** The documented machine has no arrow for "a check is declared and a
  fast pass did not run it", yet the classifier returns `scaffolded` in exactly that case
  (`src/core/pipeline.ts:217`). A picture that omits a state the code produces is the reason to own the
  machine in code: the docs diagram becomes the copy, and a check compares them.
- **Major, a lane whose evidence vanished still prints `evidence`.** `evaluateAssurance` pushes the lane
  into `satisfied` before it tests each path (`src/core/assurance.ts:170-180`), and `runAssurance` prints
  `evidence  fuzz  test/fuzz.test.ts` and counts it under "with evidence" while stderr carries the stale
  violation (`src/cli/commands.ts:336-341`). The run does fail, so nothing is silent, but the summary line
  and the bucket claim a file exists that does not. This is precisely the class the page it is documented
  on rails against. Found by writing the invariant `satisfied ⇒ evidence exists` before writing any code.
- **Major, `required` is not monotone in the obvious way and must be stated.** A required capability with
  consent (debt) is an error while an optional one is not; the invariant to pin is "adding `required`
  never removes a violation", not "required is always an error".
- **Major, docs are a copy, not an owner.** The six-state table, the arrow diagram, the sample ledger in
  `docs/assurance.md` and the sample output in `docs/sweep.md` all restate what the code computes. Two of
  those samples are already labelled snapshots because chasing them does not work; the arrow diagram is
  different, because it is a *closed set* and can be compared mechanically.
- **Nit, naming.** `machine.ts` next to `pipeline.ts` invites a third machine later. The module is a small
  generic explorer plus the two declared machines living with the code they describe.

## Ponytail pass

- **Cut**: a `slopbuster verify` subcommand. The declared check is already an argv array
  (`docs/pipeline.md`, "Declaring a capability"), so `node --test test/formal.test.ts` is the whole
  integration. A new command would add help text, parsing, MCP surface and tests to reach the same place.
- **Cut**: vendoring TLA+, Quint or a model checker. `vendor/README.md` documents why Specular is read and
  never run; the same reasoning applies, and the state space here is sixteen cells, not a protocol.
- **Cut**: property tests over `glob.ts`, `config.ts` and `sweep.ts`. They have no machine and no closed
  set; a generator over them buys confidence the existing fixtures already buy.
- **Cut**: a fourteenth capability and a seventh lane in this change. Both are public contract changes with
  schema, scaffold, skill, docs and dispatcher ripple; the question of whether to demand formal
  verification from adopting projects is a separate decision, recorded below as an option.
- **Cut**: a new rule family for verification. The gate already has a mechanism for "declared and proven"
  and the change lands there.
- **Kept**: the injected seam, the explorer, the two machine declarations, the exhaustive grid, the
  docs-versus-model comparison, the lane bucket fix, the config adoption, and the regression that proves
  each new check goes red on the bug it was written for.

## Diagram

Approved by the user on the two questions the design left open: **add the formal layer and a formal
capability to the catalog**, and **fix the stale-lane defect in this change, with a regression**. The
diagram below is the plan they approved, before any code existed.

```mermaid
flowchart LR
  subgraph core["src/core · the decision core"]
    FS["existsSync"]
    PC["classifyCapability<br/>id · entry · required · runChecks · exec"]
    LC["evaluateAssurance<br/>lanes · adapter ids"]
    SC["ruleScore · weightedMean<br/>toPercent · verdictOf"]
    BA["evaluateRatchet<br/>pruneBaseline"]
  end

  subgraph seam["the seam this change adds"]
    EX["exists: (path) => boolean<br/>defaults to existsSync"]
  end

  FS --> EX
  EX --> PC
  EX --> LC
  PC --> G1
  PC --> G2
  LC --> G3

  subgraph verify["test/formal.test.ts · exhaustive, in memory"]
    G1["pipeline grid<br/>totality · soundness · monotonicity"]
    G2["arrow witnesses<br/>every documented arrow is produced<br/>every produced arrow is documented"]
    G3["lane grid<br/>partition · satisfied implies evidence exists"]
    G4["score and ratchet algebra<br/>bounds · monotone · prune only lowers"]
    G5["masking invariants<br/>length and newlines preserved"]
  end

  SC --> G4
  BA --> G4
  MODEL["PIPELINE_MACHINE<br/>six states · twelve arrows"] --> G2
  DOC["docs/pipeline.md diagram"] -->|"docs.test.ts compares"| MODEL

  G1 --> CFG["slopbuster.config.json<br/>statechart: evidence + check<br/>assurance.model: waiver becomes evidence"]
  CFG --> PIPE{{"slopbuster pipeline --tier deep · proven"}}
  CFG --> ASS{{"slopbuster assurance · 4 with evidence"}}
```

The machine the docs draw, with the arrow the code produces and the picture does not:

```mermaid
stateDiagram-v2
  [*] --> missing
  missing --> scaffolded: evidence declared and present
  missing --> waived: the capability does not apply
  missing --> debt: it applies and the work is not done
  scaffolded --> proven: the check exits 0
  scaffolded --> broken: the check exits non-zero
  scaffolded --> scaffolded: check declared, not run in a fast pass
  proven --> broken: evidence deleted or check fails
  broken --> scaffolded: restore the evidence
  broken --> proven: fix it and re-run
  waived --> scaffolded: the work is adopted after all
  debt --> scaffolded: the blocking work is done
```

The input space, which is small enough to print:

```text
pipeline · 16 cells × 13 capabilities
  entry      evidence present  check   runChecks  exec   required
  absent     -                 -       -          -      no | yes
  waived     -                 -       -          -      no | yes
  debt       -                 -       -          -      no | yes
  evidence   yes               yes     no         -      no | yes
  evidence   yes               yes     yes        ok     no | yes
  evidence   yes               yes     yes        fail   no | yes
  evidence   yes               no      -          -      no | yes
  evidence   no                any     any        any    no | yes

assurance · lanes × evidence existence × adapter configured
  missing · waived · debt · evidence(all present) · evidence(one gone)
```

## Boundary

This proves the classifiers are total over their grids, that no cell reaches a state the model does not
name, that every documented arrow is reachable, and that the lane buckets partition the lanes. It does not
prove anything about the repository being scanned, it does not model concurrent runs, and it is not a
refinement proof of the engine around the classifiers: `--tier deep`, the adapter runner and the report
renderers stay covered by the tests they already have.

## Verification plan

1. `node --test "test/**/*.test.ts"` — the suite, now including the formal file.
2. `npm run lint`, `npm run typecheck`, `npm run build`.
3. `node bin/slopbuster.ts check`, `sweep`, `pipeline`, `assurance`, `upstream`.
4. Put one instance of each bug back and watch the new check go red: an undocumented arrow, a lane whose
   evidence is gone counted as satisfied, a score above 100.
5. `docs/assurance.md` sample ledger and `docs/sweep.md` lane sample re-copied from a real run, or labelled
   a snapshot.

## Closing

Built and verified. The pipeline's six states and the lanes' five are now declared in code, explored by
`src/core/machine.ts`, and checked against the classifier over an enumerated domain by
`test/formal.test.ts`; `properties` is the fourteenth capability and the seventh lane; and both the
`statechart` capability and the `model` lane are declared with evidence instead of a waiver. The `model`
waiver is gone because the sentence it carried — "no lifecycle to model" — stopped being true the moment
the classifier got a machine.

```mermaid
flowchart TD
  subgraph core["the decision core"]
    PC["classifyCapability<br/>+ exists seam"]
    LC["evaluateAssurance<br/>+ exists seam, + stale bucket"]
    AD["configuredAdapterIds<br/>one owner of 'would run'"]
  end
  MACH["src/core/machine.ts<br/>exploreMachine · machineViolations<br/>reachedEveryState"]
  PM["PIPELINE_MACHINE<br/>6 states · 12 arrows"]
  LM["LANE_MACHINE<br/>5 states · 8 arrows"]
  PC --> PM
  LC --> LM
  PM --> MACH
  LM --> MACH
  MACH --> FT
  PC --> FT
  LC --> FT
  AD --> CL["runAssurance · the CLI renderer"]
  AD --> MC["renderAssurance · the MCP renderer"]
  CL --> FT
  MC --> FT
  subgraph FT["test/formal.test.ts · 17 checks"]
    G1["18 cells × 14 capabilities<br/>totality · soundness · monotonicity"]
    G2["arrow witnesses, both directions"]
    G3["lane cells: partition, satisfied implies evidence"]
    G4["score and verdict algebra"]
    G5["masking: length, newlines, positions"]
  end
  FT --> CFG["slopbuster.config.json<br/>statechart · properties · model adopted"]
  CFG --> PIPE{{"pipeline --tier deep · 3 proven"}}
  CFG --> ASS{{"assurance · 5 with evidence, 1 waived, 1 debt"}}
  DOC["docs/pipeline.md · docs/assurance.md"] -->|"docs.test.ts compares the drawn machine"| PM
  SK["skills/assurance-properties"] --> CFG
```

### EGM pass 2, on the built change

Reviewers ran in this context again, so this is **not** an independent Goldfish review either.

| Id | Severity | Finding | Outcome |
| --- | --- | --- | --- |
| F1 | Blocker | `PIPELINE_MACHINE` declared an arrow no run produces (`scaffolded` to `scaffolded` on `check-not-run`) and omitted the one that does (`proven` to `scaffolded`). Found by the arrow check on its first run, not by reading. | arrow corrected; the page's diagram updated and now compared against the machine by `docs.test.ts` |
| F2 | Blocker | a lane whose evidence vanished stayed in the `satisfied` bucket, so the summary claimed a file that was not on disk. Reproduced with `exists: () => false`; the run failed, but the line lied. | `stale` bucket in the report, in the CLI and in the MCP renderer, plus two regressions |
| F3 | Major | both call sites passed every adapter id, so a lane naming a **disabled** adapter counted as proved while the deep run would skip it. | `configuredAdapterIds` as the one owner, and a test that a disabled adapter leaves the lane stale |
| F4 | Major | the page said `scaffolded` means "nothing checks it", which is false for a capability with a declared check in a fast pass. | state table and enforcement table rewritten; the gate behaviour (a declared check fails only under `--tier deep`) documented rather than changed |
| F5 | Major | the page never said a **broken** capability is an error even when it is not required, which the classifier has always done. | stated in the enforcement table and the machine section; the grid asserts it |
| F6 | Nit | the first draft of the docs section said "sixteen cells" and pointed at a picture below it that had moved above. | corrected to eighteen, and one machine in the page instead of two |
| F7 | Nit | an earlier draft of the docs section repeated the state diagram, which `docs.test.ts` would have rejected as a duplicate. | merged into the single diagram the six-state table introduces |
| F8 | Unresolved | `test/formal.test.ts` is 617 lines, past the 600-line cap SB501 sets for `src/`. Tests are outside that rule's scope, and splitting would give one artifact two entry points. | recorded here; the trigger to split is a second machine or a third algebra joining the file |
| F9 | Unresolved, pre-existing | `npm run test` fails four `test/setup.test.ts` cases that pass under `node --test "test/**/*.test.ts"`. Reproduced on the pristine tree with the change stashed, so this change neither causes nor fixes it. | reported, not fixed |

### What the checks were proved to catch

Each check was made to fail on the bug it was written for, then restored:

| Mutation put back | What went red |
| --- | --- |
| `satisfied.push(lane)` unconditionally | `test/formal.test.ts` (lane arrows, satisfied-implies-evidence), `test/assurance.test.ts` ×2, `test/cli.test.ts` |
| the `proven` to `scaffolded` arrow removed | `test/formal.test.ts` (arrows), `test/docs.test.ts` (drawn machine) |
| `ruleScore` made non-monotone | `test/formal.test.ts` (score algebra) |
| the `scaffolded` self-loop restored | `test/formal.test.ts` (arrows) |

### Specular

Two findings were written to `spec/findings.json` in Specular's format, CR-1 (the stale lane) and CR-2
(the disabled adapter), both with the code-level reproduction that produced them. `slopbuster check` read
the artifact through the `specular-findings` adapter and went red at 87.5, below the 90 floor, which is
the adapter doing its job. Both were already fixed, so the artifact then held an empty findings list, the
run went green at 100.0, and the artifact was not retained: a resolved-only file reports a pass that never
happened.

### Verified

```text
node --test "test/**/*.test.ts"   352 tests, 352 pass
npm run lint                      clean
npm run typecheck                 clean
npm run build                     clean
node bin/slopbuster.ts check      100.0 PASS, 0 findings
node bin/slopbuster.ts check --tier deep   100.0 PASS, chaos-faults pass
node bin/slopbuster.ts pipeline   14 capabilities · 3 required · 3 proven
node bin/slopbuster.ts assurance  7 lanes · 5 with evidence, 1 waived, 1 as debt
node bin/slopbuster.ts sweep      53 files · 165 candidates · 7 lanes
node bin/slopbuster.ts upstream   every vendored file matches its commit
```

### Not checked, and why

- **A browser walk.** This change renders nothing; there is no flow to drive and no recording to make.
- **`npm run test` as a script.** Four `test/setup.test.ts` cases fail under it and pass under the same
  glob run directly, on the pristine tree as well. F9 above.
- **desloppify.** Not installed here, so its two adapters are `skip` and the gate says so under
  **Not checked**.
- **The mutation lane.** Still debt: Stryker is not installed. This change adds an enumeration over the
  classifier, not a mutation score over the tree.
- **Independent review.** Every review pass in this record ran in the working context.
