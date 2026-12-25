# The pipeline layer

The 24 rules score tidiness. The deep lanes record six risks. Neither tells an agent how to stand the
machinery up in the first place, which is what this layer is for: fourteen capabilities, each with a
runbook, a declaration, and a check that fails without the artifact.

## The fourteen

| Capability | Question | Runbook |
| --- | --- | --- |
| planning | was this argued before it was written, and closed once it is built? | `pipeline-planning` |
| policy | does this project have rules of its own? | `pipeline-policy` |
| tooling | does the language toolchain run on every change? | `pipeline-tooling` |
| contract | can the two halves disagree about a field? | `pipeline-contract` |
| webui | can every flow the interface offers survive a click by something that did not write it? | `pipeline-webui` |
| ontology | are the domain concepts written down once? | `pipeline-ontology` |
| statechart | does a stateful feature have a model? | `pipeline-statechart` |
| properties | is every law the code states true on its whole domain, or only on one example? | `assurance-properties` |
| fuzz | does hostile input break the parser? | `assurance-fuzz` |
| mutation | would a wrong line fail a test? | `assurance-mutation` |
| dst | does it survive a hostile clock? | `assurance-dst` |
| model | does the lifecycle hold under interleaving? | `assurance-model` |
| chaos | what if a dependency vanishes? | `assurance-chaos` |
| inventory | is every claimed concept checkable? | `assurance-inventory` |

Seven of these reuse the lane skills, which now carry a setup track as well as a decision. Seven are new.
Every runbook has a TypeScript track and a Python track; a repository picks one per capability.

## Six states, and only one of them counts

| State | Meaning |
| --- | --- |
| missing | no entry in config |
| scaffolded | the artifact exists and no check has run: none is declared, or this pass did not run it |
| proven | the artifact exists and the `check` command passes |
| broken | the artifact was declared and is gone, or its check failed |
| waived | the capability does not apply, with a reason |
| debt | it applies and the work is not done, with a reason |

The six states are one machine. Every arrow is a command somebody runs, which is why a capability cannot
drift from `proven` to `missing` without a run saying so.

```mermaid
stateDiagram-v2
  [*] --> missing
  missing --> scaffolded: evidence declared and present
  missing --> waived: the capability does not apply
  missing --> debt: it applies and the work is not done
  scaffolded --> proven: the check exits 0
  scaffolded --> broken: the check exits non-zero
  proven --> scaffolded: a later pass does not run the check
  proven --> broken: evidence deleted or check fails
  broken --> scaffolded: restore the evidence
  broken --> proven: fix it and re-run
  waived --> scaffolded: the work is adopted after all
  debt --> scaffolded: the blocking work is done
```

A waiver is a factual claim about the code. Debt is for work you have not done. The distinction matters
because a waiver written for unfinished work is a false sentence in a config file, and the next reader has
no way to tell it from a true one.

## The machine is checked, not drawn

Those six states are a finite state machine, and the tool owns it in code: `PIPELINE_MACHINE` in
`src/core/pipeline.ts`, explored by `src/core/machine.ts`. Two checks keep it honest, and both run in the
pull-request gate rather than the nightly one, because they are unit tests over an enumerated domain.

```bash
node --test test/formal.test.ts
```

**Every cell, not every example.** `classifyCapability` reads an entry kind, an evidence existence, a
declared check, the run flag, the subprocess outcome and the required flag. That is eighteen coherent
cells, and the suite walks all of them against all fourteen capabilities: a capability is one of the six states,
`proven` implies the evidence exists and the check ran and passed, a broken capability is an error whether
or not it is required, and adding `required` never removes a violation.

**Every arrow.** Each arrow in the picture above is a named event applied to the cells it applies to, and
the set of state changes the classifier really produces is compared with the set the machine declares. An
arrow that never happens and a change nobody drew both fail.

That comparison disagreed with the machine twice on its first run, which is the argument for it:

- a capability with a declared check reported `scaffolded` in a pass that did not run the check, and the
  page's picture had no arrow for it;
- the first version of the machine drew that case as a self-loop on `scaffolded`, and the check rejected it
  as an arrow no run produces. The code has a real transition: a proven capability that a later fast pass
  does not re-check goes back to `scaffolded`, because that pass proves nothing.

A capability whose evidence is gone, or whose check fails, is an error even when it is not in `required`:
the declaration is the claim, and a broken declaration is a false sentence whether or not the project
promised it. `scaffolded` splits the same way in the gate: with no check declared it fails a required
capability, and with a check declared it fails only under `--tier deep`, because the fast pass does not run
checks by definition.

This repository answers both `statechart` and `properties` with that one file, and that is not double
counting: the machine asks whether the states and arrows the code produces are the ones it draws, and the
property suite asks whether the laws hold on every cell of the grid. One artifact, two questions, and each
question fails on its own kind of rot — a dead arrow, or a cell that breaks an invariant.

What this proves and what it does not: the classifier is total over its grid and its arrows are the drawn
ones. It says nothing about the repository being classified, and it is not a refinement proof of the engine
around it — the adapter runner, the deep tier and the report renderers stay covered by the tests they
already have.

## Declaring a capability

```json
{
  "pipeline": {
    "required": ["tooling", "contract"],
    "tooling": { "evidence": ["eslint.config.js"], "check": ["eslint", "."] },
    "contract": {
      "evidence": ["contract/openapi.yaml"],
      "check": ["node", "scripts/check-contract.mjs"]
    },
    "mutation": {
      "debt": "Stryker is not installed, and the suite has never been measured against injected faults."
    }
  }
}
```

`check` is an argv array, never a shell string, so the same config behaves the same on every platform. It
must exit non-zero when the artifact is deleted or stops working. A check that passes with the artifact
removed proves nothing and is worse than no check, because it will be trusted.

## Where each state is enforced

| Command | What it proves |
| --- | --- |
| `slopbuster check` | a required capability is declared, and its evidence exists; a declared capability whose evidence is gone or whose check failed is an error either way |
| `slopbuster check --tier deep` | the same, and every required check command passes |
| `slopbuster pipeline` | the same, with every capability listed including the ones nobody claimed |
| `slopbuster sweep` | what the corpus shares and what each lane can see, so the ontology and the waivers are read against the tree rather than from memory |
| `slopbuster doctor --require a,b` | the named adapters are `ready`, not `marker` and not `skipped` |

The split is deliberate. A check command can be a mutation run or a model check, which takes minutes, so
it belongs in the nightly job for the same reason the other deep checks do. A check too slow to run is a
check that gets deleted.

## The order

```mermaid
flowchart LR
  P[planning] --> PO[policy] --> T[tooling] --> C[contract]
  C --> W[webui] --> O[ontology] --> S[statechart] --> P[properties] --> F[fuzz]
  F --> M[mutation] --> D[dst] --> MD[model] --> CH[chaos] --> I[inventory]
```

Each one assumes the one before it. The walkthrough comes before the glossary, because the flow is where a
person notices the word nobody has named. The statechart names the states, the properties quantify the
laws over them, the fuzzer perturbs the boundary behind them, and the mutation score says whether any of it
would notice a wrong line; the model tells you which invariant is worth two hours of TLC.
Doing them out of order produces artifacts nobody reads.

## The loop around the fourteen

That ramp says what to build and in which order. It does not say when a change gets reviewed, and a
checklist of fourteen artifacts can be complete on a change nobody argued about. The loop closes that gap,
and it is the same loop the maintainers run by hand:

```mermaid
flowchart TD
  D[design] --> E1[EGM review]
  E1 --> PT[ponytail on the plan]
  PT --> D1[plan diagram, shown to the user]
  D1 --> V{the user validates it?}
  V -->|changes requested| E1
  V -->|approved| CODE[write the code]
  CODE --> SWP[slopbuster sweep]
  SWP --> PIPE[slopbuster pipeline]
  PIPE --> WALK[walk every new flow in a browser]
  WALK -->|a flow is broken| CODE
  WALK --> E2[EGM review of what was built]
  E2 --> SPEC[Specular reproduces each claim]
  SPEC --> FIX[fix the findings]
  FIX --> Q{a pass reports<br/>a Blocker?}
  Q -->|yes, under the cap| E2
  Q -->|no| REC[record the flow,<br/>draw it as built]
  REC --> D2[the diagram and the recording,<br/>shown to the user]
  D2 --> AP{the user approves them?}
  AP -->|changes requested| REC
  AP -->|approved| CLOSED[record closed, pull request carrying<br/>both diagrams and the recording]
```

**Before the code exists**, in this order and not as a menu:

1. `egm-review` on the design. It is the only step that catches "this is the wrong feature".
2. `ponytail` on the plan it produced. It is the only step that stops a speculative abstraction, which is
   cheap to cut before the file exists and expensive to cut after.
3. The plan diagram, shown to the user, who validates it before any code is written. What is being built,
   drawn once, so the validation has something specific to reject. A diagram the user rejects goes back to
   the EGM pass rather than straight to a redraw: a picture someone rejects is usually a design they
   reject.

**No first line of code until the user answers.** Silence is not approval, an unanswered diagram is not a
design, and an agent that reads "they did not object" as a yes has skipped the only step that costs nothing
before the code exists. A change small enough to skip the record is small enough to skip the diagram, and
there the go-ahead is the sentence in the conversation.

**After the code exists**, in this order:

0. `slopbuster sweep` reads the change against the rest of the tree. It is the only step that answers "is
   this word, unit or value already written somewhere else, and does anything own it", and it is the step
   that keeps a waiver from outliving the risk it dismissed. Its rows are questions: answer them in the
   change, or say which rows the change did not touch.
1. `slopbuster pipeline` lists every capability and runs the check for each required one. `slopbuster
   check` scores the code. Put `--tier deep` on the nightly job, not on this pass.
2. A change that renders something is walked before it is reviewed: every flow, button and form it added,
   driven in a real browser, and a flow you cannot reach is a Blocker. It comes before EGM because a
   reviewer should not be reading a screen that does not work, and a green suite is not the walk, because
   the flow that breaks is the one nobody wrote a spec for. `pipeline-webui` is the runbook.
3. `egm-review` again, this time on the change as built rather than the design it came from. A design that
   passed can still be implemented into something a reader cannot follow.
4. Specular's job at this point is reproduction: a finding becomes real by being reproduced at the code
   level, written where the `specular-findings` adapter reads it. This repository ships that format, not
   the whole upstream workflow, so the honest claim is "the artifact is in the shape the adapter parses".
5. Fix what the pass found, then review again. The loop exits when a full pass reports no Blocker. It is
   bounded: a Blocker that survives the second iteration means the fix addressed the symptom, so it goes
   into the record as unresolved with the reason instead of looping. A reviewer that did not run is
   `not run`, never "no findings".

The loop is for the same changes planning already calls risky: a schema, a payment, an auth path, a
migration, a parser boundary, a retry. A typo fix does not owe anyone two review passes, and a pipeline
that demands one is a pipeline people route around.

## Two diagrams, both artifacts

The workflow says show the user. Both diagrams are drawn in the conversation and kept in the planning
record, because the conversation is not where a later reader looks:

| Section | When | What it shows |
| --- | --- | --- |
| `## Diagram` | before the code | the shape being built: components, data flow, or the state machine |
| `## Closing` | after the loop exits | the shape as built, next to the claim it satisfies |

The record is `.planning/<date>-<slug>.md` and the runbook is
[pipeline-planning](../skills/pipeline-planning/SKILL.md). Both diagrams reach the pull request body, and
they reach it after the user has approved them, because that body is written for the one reader who was not
in the conversation: the plan shows what was agreed, the closing one shows what the code became, and the
difference between the two is usually the most interesting line in the review.

Be precise about who checks that. `slopbuster` classifies a capability by evidence that exists and a check
command that exits zero; it never reads a planning record. The assertion that both diagrams are present is
what the project's own `scripts/check-planning.mjs` makes, written from the runbook, and it is the reason
the runbook tells you to write that script.

### The recording, which is the third artifact

A change that renders something also produces a recording of the flow it added, and it goes into the pull
request next to the diagrams. It is made by the agent in its own browser after the loop exits, not by CI: a
CI video shows a test run, and what the reviewer needs to see is the product. Under
`.planning/demo/<date>-<slug>.gif`, referenced by its branch URL with `?raw=true`, because a relative path
in a pull request body resolves against the default branch and 404s for the life of the change. The size cap
and the recorder are in [pipeline-webui](../skills/pipeline-webui/SKILL.md).

## When a check finds a bug: the class gate

Every check in this tool reports an instance. The instance is not the deliverable:

| Step | What it means |
| --- | --- |
| name the class | one sentence with a quantifier, not a file and a line |
| hunt the class | grep, `slopbuster sweep`, the other half of the contract, the generated copy, the fixtures |
| fix the class | one change if the fix is the same everywhere; a shrink-only allowlist if it is not |
| land the gate | a project rule with a fixture, an invariant, a scoped floor, or the lane whose risk this is |
| prove it | put one instance back and watch the new check go red |
| record it | an inventory row, and one sentence naming the bug the rule prevents |

Two of those deserve repeating. A gate that stays green on the bug it was written for is worse than no
gate, because the next reader trusts it. And a rule that fires on healthy code gets deleted with the next
cleanup, so a class rule is retired the first time it is wrong twice. The runbook is
[pipeline-bugclass](../skills/pipeline-bugclass/SKILL.md).

## What this layer cannot do

- **It cannot decide the capabilities.** The tool knows fourteen names and their questions. Whether a
  particular repository has a contract to share is a judgement about that repository.
- **It cannot tell a good waiver from a lazy one.** It enforces that the sentence exists and is a
  sentence. Review is what separates them.
- **It does not run the setup.** The runbooks tell an agent what to install, what to write, and what to
  check. Writing the files is the agent's work, which is why each runbook ends with a command that fails
  until it is done.
- **It cannot see the loop.** Whether the review ran, whether the reviewer was independent, whether a
  diagram was drawn, and whether a flow was actually clicked are facts about a conversation, not about a
  file. What the tool sees is the record the loop leaves behind, which is the whole reason the record
  exists.
- **It cannot decide what the sweep found.** `slopbuster sweep` counts shared words and risk signals. It
  does not know that `amount` is cents, and it does not know that a `setTimeout` matters, so every row is a
  question and the command never fails a run. It also cannot read a file over 4 MB, and it names the files
  it skipped rather than counting them as read. See [The sweep](sweep.md).
