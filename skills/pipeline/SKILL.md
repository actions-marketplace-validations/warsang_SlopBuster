---
name: pipeline
description: >-
  Set up the fourteen capabilities a repository needs before AI-written code is safe to merge. Use when a
  project is adopting SlopBuster, when `slopbuster pipeline` reports missing capabilities, or when
  someone asks what else a serious pipeline has beyond linting.
license: MIT
---

The fast rules score tidiness. They cannot tell you the frontend and backend disagree about a field, that
the parser panics on a nested brace, that the tests pass when the logic is deleted, or that the law the
code states holds on one example. Fourteen capabilities cover that ground, and each one is a file that
exists plus a command that fails without it.

## The order

Do not do these in parallel. Each one assumes the one above it, and the cheap ones expose the work the
expensive ones would otherwise hide.

```mermaid
flowchart TD
  P[planning] --> PO[policy]
  PO --> T[tooling]
  T --> C[contract]
  C --> W[webui]
  W --> O[ontology]
  O --> S[statechart]
  S --> PR[properties]
  PR --> F[fuzz]
  F --> M[mutation]
  M --> D[dst]
  D --> MD[model]
  MD --> CH[chaos]
  CH --> I[inventory]
```

- **planning** first, because a review protocol changes what gets written at all.
- **policy and tooling** next, because they are cheap and they stop the obvious slop before it lands.
- **contract and webui** next: the field both halves compile against, and then the screens that read it. A
  wrong idea becomes a wrong type in the first and a wrong screen in the second.
- **ontology** after them, because the walkthrough is where a person notices the word nobody has named.
- **statechart, properties, fuzz** are one chain. The machine names the states, the properties quantify the
  laws over them, and the fuzzer then perturbs the boundary those laws are supposed to hold behind.
  **mutation** follows, because it measures whether any of it would notice a wrong line.
- **dst, model, chaos** are the expensive three, in that order of cost.
- **inventory** last, because it records what the other thirteen actually cover.

## The loop around the fourteen

The ramp above says what to build. The loop says when a change is reviewed, and it is two phases that meet
at the code. The full description is in
[docs/pipeline.md](../../docs/pipeline.md#the-loop-around-the-fourteen); this is the shape.

```mermaid
flowchart LR
  A[design] --> B[EGM] --> C[ponytail] --> D[plan diagram]
  D --> V{the user validates it}
  V -->|changes requested| B
  V -->|approved| E[the code] --> F[slopbuster pipeline]
  F --> K[walking every new flow]
  K --> G[EGM]
  G --> H[Specular] --> I[fix] --> G
  G -->|no Blocker| J[the recording and the built diagram]
```

- **Before code**: `egm-review` on the design, then `ponytail` on the plan, then the plan diagram shown to
  the user and validated by them. In that order, because ponytail cuts a plan and EGM replaces one. A
  diagram the user rejects goes back to the EGM pass, and silence is not approval: no code until they
  answer.
- **After code**: `slopbuster sweep` on the whole tree, then `slopbuster pipeline` and `slopbuster check`,
  then every flow the change added walked in a real browser, then `egm-review` on what was built, then
  Specular's reproduction, then the fixes. Recurse until a pass reports no Blocker; a Blocker that survives
  the second iteration is recorded as unresolved instead of looped again.
- **The walk comes before the review**, because a reviewer should not be reading a screen that does not
  work, and a green suite is not the walk: the flow that breaks is the one nobody wrote a spec for. A flow
  you cannot reach is a Blocker; a flow you could not drive is `not run`, written in the record.
- **The sweep comes first because it is the only step that reads the change against the rest of the tree.**
  It names the values, units and names the change added with no owner, and the risk signals the change grew
  in a lane that was waived. Both answers belong to the change, not to a later cleanup. See
  [docs/sweep.md](../../docs/sweep.md).
- **Both diagrams** are drawn in the conversation and kept in `.planning/<date>-<slug>.md`, as `## Diagram`
  and `## Closing`, so the claim outlives the chat window. Both reach the pull request body once the user
  has approved them, and a change that renders something carries its recording beside them.

Scope it to a risky change — a schema, a payment, an auth path, a migration, a parser boundary, a retry.
Running two review passes over a typo fix is how a pipeline loses its audience.

## How a capability becomes proven

Six states, and only one of them counts:

| State | Meaning | Fails a required capability |
| --- | --- | --- |
| missing | no entry in config | yes |
| scaffolded | the artifact exists and no check has run: none is declared, or this pass did not run it | yes, unless a check is declared |
| proven | the artifact exists and the `check` command passes | no |
| broken | it was declared and is gone, or its check failed | yes, required or not |
| waived | the capability does not apply, with a reason | no |
| debt | it applies and the work is not done, with a reason | yes |

A waiver is a factual claim about the code. Debt is for work you have not done. If you write a waiver for
work you intend to do, you have written a false sentence in a config file.

## Declare it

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

`check` is an argv array, never a shell string, so it behaves the same on every platform. It must exit
non-zero when the artifact is deleted or stops working. A check that passes with the artifact removed is
a decoration, and the next reader will assume it proves something.

## Prove it, then leave

```bash
slopbuster pipeline            # every capability, and the check for each required one
slopbuster check --tier deep   # the proving pass inside the merge check
```

`slopbuster check` on its own enforces that a required capability is declared and that its evidence
exists; it does not run the checks. Put `--tier deep` in a nightly job for the proving pass, for the same
reason the other deep checks live there: a check too slow to run is a check that gets deleted.

## Which runbook

| Capability | Skill | The question |
| --- | --- | --- |
| planning | `pipeline-planning` | was this argued before it was written, and closed once it is built? |
| policy | `pipeline-policy` | does this project have rules of its own? |
| tooling | `pipeline-tooling` | does the language toolchain run on every change? |
| contract | `pipeline-contract` | can the two halves disagree about a field? |
| webui | `pipeline-webui` | can every flow the interface offers survive a click by something that did not write it? |
| ontology | `pipeline-ontology` | are the domain concepts written down once? |
| statechart | `pipeline-statechart` | does a stateful feature have a model? |
| properties | `assurance-properties` | is the law the code states true on its whole domain? |
| fuzz | `assurance-fuzz` | does hostile input break the parser? |
| mutation | `assurance-mutation` | would a wrong line fail a test? |
| dst | `assurance-dst` | does it survive a hostile clock? |
| model | `assurance-model` | does the lifecycle hold under interleaving? |
| chaos | `assurance-chaos` | what if a dependency vanishes? |
| inventory | `assurance-inventory` | is every claimed concept checkable? |

Each runbook carries a TypeScript track and a Python track. Pick one per repository, and do not mix tracks
inside a capability: a project with two contract generators has no contract.

## Beyond the fourteen

The fourteen are the artifacts a project needs. They are not the whole method, and two runbooks sit beside
them because they apply to every capability rather than to one:

| Runbook | The question it answers |
| --- | --- |
| the delta sweep in [pipeline-ontology](../pipeline-ontology/SKILL.md) | does this change add a word, a value or a unit that nothing owns? |
| [pipeline-bugclass](../pipeline-bugclass/SKILL.md) | a check or an incident found one bug: where are the rest, and what fails on the next one? |

Neither is a fifteenth capability, because neither is an artifact: one is a step every change runs, and
the other is what you do the moment any check reports something.
