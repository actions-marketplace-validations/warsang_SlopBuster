---
name: pipeline
description: >-
  Set up the twelve capabilities a repository needs before AI-written code is safe to merge. Use when a
  project is adopting SlopBuster, when `slopbuster pipeline` reports missing capabilities, or when
  someone asks what else a serious pipeline has beyond linting.
license: MIT
---

The fast rules score tidiness. They cannot tell you the frontend and backend disagree about a field, that
the parser panics on a nested brace, or that the tests pass when the logic is deleted. Twelve capabilities
cover that ground, and each one is a file that exists plus a command that fails without it.

## The order

Do not do these in parallel. Each one assumes the one above it, and the cheap ones expose the work the
expensive ones would otherwise hide.

```mermaid
flowchart TD
  P[planning] --> PO[policy]
  PO --> T[tooling]
  T --> C[contract]
  C --> O[ontology]
  O --> S[statechart]
  S --> F[fuzz]
  F --> M[mutation]
  M --> D[dst]
  D --> MD[model]
  MD --> CH[chaos]
  CH --> I[inventory]
```

- **planning** first, because a review protocol changes what gets written at all.
- **policy and tooling** next, because they are cheap and they stop the obvious slop before it lands.
- **contract and ontology** next: the two places where a wrong idea becomes a wrong type.
- **statechart, fuzz, mutation** are one chain. A state machine gives the fuzzer its input space, and the
  fuzzer gives the mutation score something to measure.
- **dst, model, chaos** are the expensive three, in that order of cost.
- **inventory** last, because it records what the other eleven actually cover.

## How a capability becomes proven

Six states, and only one of them counts:

| State | Meaning | Fails a required capability |
| --- | --- | --- |
| missing | no entry in config | yes |
| scaffolded | the artifact exists, nothing checks it | yes |
| proven | the artifact exists and the `check` command passes | no |
| broken | it was declared and is gone, or its check failed | yes |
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
| planning | `pipeline-planning` | was this argued before it was written? |
| policy | `pipeline-policy` | does this project have rules of its own? |
| tooling | `pipeline-tooling` | does the language toolchain run on every change? |
| contract | `pipeline-contract` | can the two halves disagree about a field? |
| ontology | `pipeline-ontology` | are the domain concepts written down once? |
| statechart | `pipeline-statechart` | does a stateful feature have a model? |
| fuzz | `assurance-fuzz` | does hostile input break the parser? |
| mutation | `assurance-mutation` | would a wrong line fail a test? |
| dst | `assurance-dst` | does it survive a hostile clock? |
| model | `assurance-model` | does the lifecycle hold under interleaving? |
| chaos | `assurance-chaos` | what if a dependency vanishes? |
| inventory | `assurance-inventory` | is every claimed concept checkable? |

Each runbook carries a TypeScript track and a Python track. Pick one per repository, and do not mix tracks
inside a capability: a project with two contract generators has no contract.
