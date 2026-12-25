---
name: assurance
description: >-
  Route the deep-risk lanes. Use when `slopbuster assurance` reports a missing or waived lane, when the
  user asks about mutation, fuzz, properties, model, dst, chaos or inventory coverage, when new code grows the surface
  a lane covers, or when someone asks whether the gate proves the system is right rather than tidy.
license: MIT
---

The fast gate scores tidiness. It cannot tell you the system is right. Seven lanes cover the rest, and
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
| --- | --- | --- |
| `mutation` | `assurance-mutation` | Would a wrong line make a test fail? |
| `fuzz` | `assurance-fuzz` | What happens to the parser on hostile input? |
| `properties` | `assurance-properties` | Is the law the code states true on its whole domain, or on one example? |
| `model` | `assurance-model` | Does the durable lifecycle hold under interleaving? |
| `dst` | `assurance-dst` | Does it behave when the clock and scheduler misbehave? |
| `chaos` | `assurance-chaos` | What happens when a dependency vanishes? |
| `inventory` | `assurance-inventory` | Is every claimed concept covered by something checkable? |

Each lane is one decision with three possible answers, and the config keeps them apart:

- **evidence** — the risk applies and something checkable exists.
- **debt** — the risk applies and the work is *not done*. Say what the work is and what blocks it.
- **waived** — the risk does not apply here. A waiver is a factual claim about the code.

Debt exists because a waiver is the wrong container for unfinished work: writing "adopting Stryker would
satisfy this" as a waiver claims the risk does not apply, which is false. Three are mostly mechanical and
four are not, but all seven need a decision, so all seven have a skill.

## Coverage review: at set-up, and on every change

A lane answered in March is a claim about the March tree. The ledger checks that evidence still exists;
it cannot tell that the risk arrived, so re-reading the lanes when the code changes is your work, not the
tool's.

```bash
slopbuster sweep
```

The lanes section pairs each lane's state with the signals the tree actually contains, and says so when a
waived or debt lane still has them. In this snippet a `waived` row is marked on the lane that has it, and
the debt row is marked on the lane whose work it names:

```text
lanes  the signal each risk lane can see in the tree
  mutation   debt       46 file(s)  src/cli/commands.ts:44, src/cli/main.ts:41
  fuzz       evidence   23 file(s)  src/cli/commands.ts:442, src/cli/parse.ts:1
  properties evidence   22 file(s)  src/cli/commands.ts:130, src/cli/parse.ts:106
  model      evidence    2 file(s)  src/cli/commands.ts:90, src/core/machine.ts:51
  dst        waived      2 file(s)  src/core/engine.ts:198, src/core/exec.ts:73
     2 file(s) still carry this signal, so re-read the waiver against them: if the risk applies, the
     waiver owes evidence or debt instead.
```

What the sweep counts, and therefore what a row means:

| Lane | The signal | A change that grows it |
| --- | --- | --- |
| `dst` | clock reads, timers, entropy (`Date.now`, `setTimeout`, `Math.random`), `hrtime` | new scheduling, retry or expiry logic: the waiver may no longer be true |
| `fuzz` | parse boundaries (`JSON.parse`, `new RegExp`, `split`), files named for a parser or codec | a new input format, or a new field the parser trusts |
| `properties` | closed-set dispatch (`switch`, `Record<`, `.includes(`), `Object.keys` over a registry | a new law, a new bucket, or a domain the existing enumeration does not reach |
| `mutation` | branches and boolean operators, and the modules they sit in | a new module with logic, and no floor that covers it |
| `model` | durable writes, renames, transactions, locks, retries, queues | a new durable step, or a second writer: the lifecycle widened |
| `chaos` | subprocesses, servers, fetches, environment reads | a new dependency the code assumes is present |
| `inventory` | registries, `as const` maps, enums | a new entry in a list the product claims to support |

The rule is the same in both directions:

- **A waived lane with signals.** One decision, now: does the risk apply? If yes, the waiver owes
  evidence or debt this change. If no, sharpen the waiver so it names the signal it is dismissing — "there
  is no scheduler" survives a `setTimeout`; "we do not use time" does not.
- **A satisfied lane the change grew.** Check the coverage reaches the new surface: the fuzz target parses
  the new field, the mutation floor includes the new module, the DST scenario drives the new edge. Growth
  with no coverage is how a lane quietly becomes decoration.
- **A missing lane.** Answer it. Silence is the one answer the ledger refuses.

At set-up, this is the same pass, run once over the whole tree before you write any config. On a change,
it is the pass that keeps the set-up from rotting. Neither run is a gate: the sweep cannot decide whether
the risk applies, and it is not supposed to.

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
3. **Report the lane you did not do.** All seven appear in every run, including the waivers written months
   ago that may no longer be true.
4. **Deep work never blocks a merge.** It runs on a schedule. A check too slow to run is a check that
   gets deleted.

## When a lane finds a bug

A lane that finds one bug has found a class of them. Before fixing the instance, name the class and follow
[`pipeline-bugclass`](../pipeline-bugclass/SKILL.md): hunt the other instances, fix them together, and put
the gate in whichever lane or rule can fail on the next one. A fuzzer that found a panic and a suite that
still cannot catch that panic has been used as a search box, not as coverage.
