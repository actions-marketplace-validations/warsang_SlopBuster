---
name: assurance
description: >-
  Route the deep-risk lanes. Use when `slopbuster assurance` reports a missing or waived lane, when the
  user asks about mutation, fuzz, model, dst, chaos or inventory coverage, or when someone asks whether
  the gate proves the system is right rather than tidy.
license: MIT
---

The fast gate scores tidiness. It cannot tell you the system is right. Six lanes cover the rest, and
every one of them is either satisfied by evidence that still exists or waived with a reason someone can
argue with.

## Read the ledger first

```bash
slopbuster assurance
```

Never fill a lane yourself. Your job is to route it, and to make sure the decision lands in
`slopbuster.config.json` where the next reader can find it.

## Route, one lane at a time

| Lane | Skill | The question it asks |
|---|---|---|
| `mutation` | `assurance-mutation` | Would a wrong line make a test fail? |
| `fuzz` | `assurance-fuzz` | What happens to the parser on hostile input? |
| `model` | `assurance-model` | Does the durable lifecycle hold under interleaving? |
| `dst` | `assurance-dst` | Does it behave when the clock and scheduler misbehave? |
| `chaos` | `assurance-chaos` | What happens when a dependency vanishes? |
| `inventory` | `assurance-inventory` | Is every claimed concept covered by something checkable? |

Each lane is one decision with three possible answers, and the config keeps them apart:

- **evidence** — the risk applies and something checkable exists.
- **debt** — the risk applies and the work is *not done*. Say what the work is and what blocks it.
- **waived** — the risk does not apply here. A waiver is a factual claim about the code.

Debt exists because a waiver is the wrong container for unfinished work: writing "adopting Stryker would
satisfy this" as a waiver claims the risk does not apply, which is false. Two are mostly mechanical and
four are not, but all six need a decision, so all six have a skill.

That decision, as a route rather than a paragraph:

```mermaid
flowchart TD
  L[slopbuster assurance] --> M{missing or waived?}
  M -->|no| LEAVE[leave the lane alone]
  M -->|yes| APPLIES{does the risk apply here?}
  APPLIES -->|no| KEEP[keep the waiver, sharpen the sentence]
  APPLIES -->|yes| ADOPT[one sub-agent per lane, with that lane's skill]
  ADOPT --> ART[the artifact exists, and something fails without it]
  ART --> REV[a reviewer that did not build it]
  REV --> CFG[the decision lands in slopbuster.config.json]
```

## One sub-agent per adopted lane

Give the sub-agent the lane skill, the paths in scope, and nothing about what you expect it to
conclude. It is finished when the artifact exists **and something fails when the artifact is deleted**.
An artifact nobody checks is a paragraph in a design doc with extra steps.

Then hand the artifact to a reviewer that did not watch it being built. The vendored EGM protocol at
`vendor/elephant-goldfish-model/skills/egm-review/SKILL.md` is what that reviewer uses. If no separate
context is available, say so instead of calling it a review.

## The rules

1. **A lane is satisfied by a file that exists and a check that fails without it.** Nothing else counts.

   Know what the ledger actually verifies, because it is less than it looks: evidence paths are checked
   for existence only, a waived or debt lane is not re-examined, and an adapter whose `detect` names the
   artifact it produces is *skipped* when that artifact is deleted, which passes. That is why the
   acceptance test in each lane is "the suite or the checker goes red", not "the file is gone".
2. **Never widen a waiver to close a lane.** A waiver says the risk does not apply here. If it does apply
   and the work is not done, the honest output is a red line, not a sentence.
3. **Report the lane you did not do.** All six appear in every run, including the waivers written months
   ago that may no longer be true.
4. **Deep work never blocks a merge.** It runs on a schedule. A check too slow to run is a check that
   gets deleted.
