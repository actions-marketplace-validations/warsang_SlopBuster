# The pipeline layer

The 24 rules score tidiness. The deep lanes record six risks. Neither tells an agent how to stand the
machinery up in the first place, which is what this layer is for: twelve capabilities, each with a
runbook, a declaration, and a check that fails without the artifact.

## The twelve

| Capability | Question | Runbook |
| --- | --- | --- |
| planning | was this argued before it was written? | `pipeline-planning` |
| policy | does this project have rules of its own? | `pipeline-policy` |
| tooling | does the language toolchain run on every change? | `pipeline-tooling` |
| contract | can the two halves disagree about a field? | `pipeline-contract` |
| ontology | are the domain concepts written down once? | `pipeline-ontology` |
| statechart | does a stateful feature have a model? | `pipeline-statechart` |
| fuzz | does hostile input break the parser? | `assurance-fuzz` |
| mutation | would a wrong line fail a test? | `assurance-mutation` |
| dst | does it survive a hostile clock? | `assurance-dst` |
| model | does the lifecycle hold under interleaving? | `assurance-model` |
| chaos | what if a dependency vanishes? | `assurance-chaos` |
| inventory | is every claimed concept checkable? | `assurance-inventory` |

Six of these reuse the lane skills, which now carry a setup track as well as a decision. Six are new.
Every runbook has a TypeScript track and a Python track; a repository picks one per capability.

## Six states, and only one of them counts

| State | Meaning |
| --- | --- |
| missing | no entry in config |
| scaffolded | the artifact exists, and nothing checks it |
| proven | the artifact exists and the `check` command passes |
| broken | the artifact was declared and is gone, or its check failed |
| waived | the capability does not apply, with a reason |
| debt | it applies and the work is not done, with a reason |

A waiver is a factual claim about the code. Debt is for work you have not done. The distinction matters
because a waiver written for unfinished work is a false sentence in a config file, and the next reader has
no way to tell it from a true one.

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
| `slopbuster check` | a required capability is declared, and its evidence exists |
| `slopbuster check --tier deep` | the same, and every required check command passes |
| `slopbuster pipeline` | the same, with every capability listed including the ones nobody claimed |
| `slopbuster doctor --require a,b` | the named adapters are `ready`, not `marker` and not `skipped` |

The split is deliberate. A check command can be a mutation run or a model check, which takes minutes, so
it belongs in the nightly job for the same reason the other deep checks do. A check too slow to run is a
check that gets deleted.

## The order

```mermaid
flowchart LR
  P[planning] --> PO[policy] --> T[tooling] --> C[contract]
  C --> O[ontology] --> S[statechart] --> F[fuzz] --> M[mutation]
  M --> D[dst] --> MD[model] --> CH[chaos] --> I[inventory]
```

Each one assumes the one before it. The statechart gives the fuzzer its input space; the fuzzer gives the
mutation score something to measure; the model tells you which invariant is worth two hours of TLC. Doing
them out of order produces artifacts nobody reads.

## What this layer cannot do

- **It cannot decide the capabilities.** The tool knows twelve names and their questions. Whether a
  particular repository has a contract to share is a judgement about that repository.
- **It cannot tell a good waiver from a lazy one.** It enforces that the sentence exists and is a
  sentence. Review is what separates them.
- **It does not run the setup.** The runbooks tell an agent what to install, what to write, and what to
  check. Writing the files is the agent's work, which is why each runbook ends with a command that fails
  until it is done.
