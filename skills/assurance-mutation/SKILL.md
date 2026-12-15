---
name: assurance-mutation
description: >-
  Adopt or waive the mutation lane. Use when the ledger says mutation is missing or waived, when someone
  asks whether the test suite would catch a broken line, or when a change touches core logic that tests
  claim to cover.
license: MIT
---

A suite can pass on anything. Mutation testing breaks the code on purpose and counts how many breaks the
tests notice. A low score is not a style problem: it means the tests describe the code without constraining it.

Read `guide.md` for the method, the tool options and a worked floor.

## Decide first

Adopt when there is logic worth breaking: branching, arithmetic, state transitions, parsing, permission
checks. This is the highest-value lane and the hardest to waive honestly.

Waive only when the code has no decisions of its own, for example a thin wrapper that only forwards to a
framework. Say which files you mean and why the decisions live elsewhere.

## When you adopt

A deep adapter with a floor, not a script in a Makefile:

```json
{
  "id": "mutation",
  "title": "mutation score",
  "tier": "deep",
  "detect": ["file:stryker.config.json"],
  "command": "npx",
  "args": ["stryker", "run", "--reporters", "json"],
  "parse": "exit",
  "weight": 3,
  "blocking": true,
  "enabled": true,
  "timeoutMs": 3600000
}
```

`tier: deep` keeps it out of the pull-request gate. It runs in `.github/workflows/deep.yml`, nightly.

## Adoption is two files, not one

The adapter alone is defeated by deleting the file it detects on: no marker means `skip`, and a skip
never fails. So adoption is the adapter **and** an `assurance.mutation` entry naming it, which is what
turns a missing tool into a red lane:

```json
"assurance": { "mutation": { "evidence": ["stryker.config.json"], "adapter": "mutation" } }
```

## Done means

The score is recorded, the floor is at or just under it, and lowering the floor fails a run. Prove that
once by lowering it a point and confirming the red. Also confirm the tool is actually installed and
resolvable: an absent command is a silent skip, which reads as green. Keep the adapter's `detect` on the
tool's config file and put the floor in the tool's own config, because `minScore` is only honoured by the
parser that reports a score.

## Boundary

A mutation score measures the suite's grip on the code, not the code's correctness. A suite can kill every
mutant of a specification that was wrong to begin with. That is what `assurance-model` is for.

## Set it up

**TypeScript.** `npm i -D @stryker-mutator/core @stryker-mutator/vitest-runner`, then scope it to the code
that decides things rather than the whole tree:

```json
{
  "mutate": ["src/core/**/*.ts", "!src/**/*.test.ts"],
  "testRunner": "vitest",
  "thresholds": { "high": 80, "low": 70, "break": 70 },
  "reporters": ["json", "clear-text"]
}
```

**Python.** `pip install mutmut`, then in `setup.cfg`:

```ini
[mutmut]
paths_to_mutate=app/core,app/domain
runner=python -m pytest -x -q
```

The floor is the point. A mutation score with no `break` threshold is a dashboard; add it and the job
fails below it.

```json
{
  "mutation": {
    "evidence": ["stryker.config.json"],
    "check": ["npx", "stryker", "run", "--reporters", "json"]
  }
}
```

Trap: start at the measured score and raise it by five. A floor set at an aspiration is a red build that
somebody disables in a week.
