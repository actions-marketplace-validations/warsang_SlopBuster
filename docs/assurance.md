# Deep assurance

The fast gate answers one question: *is this change sloppier than the tree it landed in?* It cannot
answer a different one: *is this system right?* A file can pass every rule here and still lose data
under a retry.

The model this borrows from answers that second question with six separate lanes — mutation, fuzzing,
TLA+ models, deterministic simulation, chaos, and a concept inventory, all held by a single assurance
manifest. Those workflows are 1,678 lines of YAML and a Java toolchain, and none of them can be copied
into another repository: they are wired to that repository's workspaces, its runner image and its
domain.

What travels is the **shape**, and it is one shape, not seven:

> Every risk lane is either satisfied by evidence that still exists, or waived with a reason someone
> can read and argue with. Silence is the only answer that fails.

So SlopBuster ships no fuzzer, no model checker and no mutation runner. It ships the ledger that makes
those things impossible to forget, and it stays out of the way of whichever tool you choose.

```bash
slopbuster assurance
```

```
assurance  7 lanes

  debt      mutation    Stryker is not installed and the suite is not measured against injected…
  evidence  fuzz        test/hostile-input.test.ts
  evidence  properties  test/formal.test.ts
  evidence  model       src/core/machine.ts, test/formal.test.ts
  waived    dst         One run is a single synchronous pass with no network, gates execute in…
  evidence  chaos       test/chaos.test.ts via chaos-faults
  evidence  inventory   testdata/rule-fixtures.json, test/rule-coverage.test.ts

5 with evidence, 0 stale, 1 waived, 1 as debt, 0 missing

a waived lane is not re-examined on each run: only evidence is checked for existence. Re-read your
waivers when the code under them changes, because nothing here can tell that the risk arrived.
`slopbuster sweep` shows which waived lanes the tree still carries signals for.
```

This output is copied from a real run of this repository, abridged on the long reasons, with the `…`
marking where. The first draft of this page showed four lanes and claimed "4 waived", which was never
true — a reminder that a sample ledger is a claim like any other. The `model` lane used to read `waived`
on this page, and it stopped being true when `src/core/machine.ts` gave the pipeline's own state machine a
model: a waiver that says there is no lifecycle to model does not survive the discovery of one.

The footer is the part that matters on a change. A lane answered in March is a claim about the March
code, and the ledger cannot tell that the risk arrived afterwards, so the command says so out loud rather
than implying every waiver is re-checked on every run.

## The seven lanes

| Lane | The question it asks | Genuinely mechanical? |
|---|---|---|
| `mutation` | Would a wrong line make a test fail, or does the suite pass on anything? | **Yes.** Stryker, `mutmut`, `cargo-mutants` all emit a score. Wire it as a `deep` adapter with a floor. |
| `fuzz` | What happens to the parser when the input is hostile rather than typical? | **Yes, with work.** A property test over a seeded input corpus is usually enough and needs no tool. |
| `properties` | Is the law the code states true on its whole domain, or only on the example someone typed? | **Yes, once the domain is written down.** Exhaustive enumeration when the space is finite; a generator when it is not. |
| `model` | Does the durable lifecycle hold its invariant under interleaving, or only on the happy path? | **No.** Someone must decide what the states are. TLA+ or a statechart, then TLC/Quint to check it. |
| `dst` | Does it still behave when the clock, the scheduler and the network misbehave? | **No.** Needs a simulation kernel built into the product. |
| `chaos` | What does it do when a dependency it assumed is present is not? | **No.** Needs a real dependency to remove at the wrong moment. |
| `inventory` | Is every concept the project claims to handle covered by something checkable? | **Half.** Pairing a concept with its check is mechanical; deciding the concepts is not. |

Three of seven are mechanical. That ratio is the answer to "should we port these": porting seven scripts
would buy one tool and six documents. Classifying seven lanes buys the enforcement that all seven ever
get decided, with the tool left to the repository that has the problem.

## Two tiers, because these do not belong in a PR

A mutation run over a 6,000-line tree is minutes. A TLC model check can be hours. Neither belongs in
the gate that has to finish before someone merges.

Mark an adapter `"tier": "deep"` and it is skipped in a normal `check`, listed under **Not checked**
with the reason, and run only when asked:

```bash
slopbuster check --tier deep
```

Put that on a schedule, not on `pull_request`. The fast gate stays fast enough that people run it, and
the deep gate runs nightly where nobody is waiting for it. A check that is too slow to run is a check
that gets deleted.

The ratchet still applies, with one honest caveat: `minScore` is read only by the `desloppify` parser,
which reports a score. An adapter on `exit` or `stream` fails on its exit status, and an adapter on
`artifact` fails on whatever its parser decides — so put the floor where the tool reports a number, and
let the rest fail on exit code.

## Answering a lane

Every lane takes the same three-step decision, and the config keeps the answers apart because they are
different claims.

```mermaid
flowchart TD
  L[seven lanes, on every run] --> APPLIES{does the risk apply here?}
  APPLIES -->|no| WAIVED[waived: a factual claim, eight words, a full stop]
  APPLIES -->|yes| EXISTS{a checkable artifact exists?}
  EXISTS -->|yes| EV[evidence: a path that must still exist]
  EXISTS -->|no| DEBT[debt: the work, and what blocks it]
  EV --> ROT{still there next run?}
  ROT -->|no| STALE[stale: the command fails]
  ROT -->|yes| SAT[satisfied]
  WAIVED --> ARGUE[a reviewer argues with the sentence]
  DEBT --> ARGUE
```

**With evidence**, when something checkable exists:

```json
{ "fuzz": { "evidence": ["test/hostile-input.test.ts"] } }
```

The command fails when a named file is gone, or when `adapter` names an adapter that is not configured or
is configured and disabled, because a disabled adapter runs nothing. Evidence that nobody updates is the
same lie as a comment that describes old code.

## The buckets are a machine, and the code owns it

`LANE_MACHINE` in `src/core/assurance.ts` names the five states a lane can be in — `missing`, `waived`,
`debt`, `satisfied`, `stale` — and `src/core/machine.ts` explores it. `test/formal.test.ts` then walks every lane
cell (an entry kind, whether its evidence is on disk, whether its adapter is configured) against every
lane, and compares the transitions the classifier really produces with the ones the machine declares.

Two invariants there are worth naming, because both were false when the check was written:

- **`satisfied` implies every file it names is on disk and its adapter is configured.** A lane whose
  evidence vanished used to stay in the `satisfied` bucket, so `slopbuster assurance` printed
  `evidence  fuzz  test/fuzz.test.ts` and counted it under "with evidence" while stderr carried the stale
  path. The run still failed, so nothing was silent, but the summary line claimed a file that was gone. The
  lane now lands in `stale`, the count says so, and the same fix applies to the MCP renderer because it was
  one class with two instances.
- **The buckets partition the lanes.** Every lane is in exactly one of them, in every cell. A lane that
  fell out of all five would be a lane the ledger had forgotten, which is the failure mode this whole page
  exists to prevent.

`stale` is not something you can write in the config: the config holds three kinds of entry, and `stale` is
what the tool finds when it reads one of them against the tree.

**With a waiver**, when the risk does not apply:

```json
{ "dst": { "waived": "The tool holds no scheduler and no network: it reads a tree, scores it and exits in one pass." } }
```

A waiver must be at least eight words and end in a full stop, because "n/a" is not a decision — it is a
decision nobody recorded. A lane cannot be both waived and evidenced; claiming both hides which one is
true.

## What an agent does with this

This is the part that makes the lanes reachable without a human writing seven frameworks. Split by lane,
because each lane needs a different kind of attention.

Every lane has a skill, so an agent can be pointed at one decision instead of a document. The router is
`skills/assurance/SKILL.md`; it names `assurance-mutation`, `assurance-fuzz`, `assurance-properties`,
`assurance-model`, `assurance-dst`, `assurance-chaos` and `assurance-inventory`, and each carries a `guide.md` with the
method. `test/skills.test.ts` fails when a lane has no skill, for the same reason a rule with no fixture
fails: an undocumented decision is one nobody makes.

**The orchestrator** never fills a lane itself. It reads `slopbuster assurance`, lists the lanes that
are `missing` or `waived`, and decides per lane: adopt, or keep the waiver and sharpen the reason. It
writes the decision into the config, which is the only place it can be inspected later.

**The coverage review** is how that decision survives the change that made it stale. `slopbuster sweep`
prints each lane next to the signals the tree actually contains — clock reads for `dst`, parse boundaries
for `fuzz`, decision sites for `mutation`, durable writes for `model`, subprocesses and sockets for
`chaos`, registries for `inventory` — and marks the waived or debt lane that still has them. Two answers
follow, and both are one line in the config: re-read the waiver, because the risk may have arrived after
it was written, or grow the lane, because the change added a surface the old artifact does not reach.
Neither is a gate; the judgement stays with the agent and the reviewer. The method is
[The sweep](sweep.md), and the router is [`skills/assurance/SKILL.md`](../skills/assurance/SKILL.md).

**One sub-agent per lane that is being adopted.** Give it the lane question, the paths in scope, and the
artifact it must produce. It is done when the artifact exists and something fails if the artifact is
deleted:

| Lane | The artifact | What must fail if it rots |
|---|---|---|
| `mutation` | a deep adapter with a floor | the nightly run, on the score |
| `fuzz` | a test feeding hostile input to every parser | the suite, on a throw |
| `properties` | a law, its domain, and a check that walks the whole domain | the suite, on the cell that breaks the law |
| `model` | the model plus its config, and the invariant named | the model checker, on a violated invariant |
| `dst` | a scenario and its depth metric | the nightly run, on the baseline |
| `chaos` | the fault injected and the expected degradation | the nightly run, on the assertion |
| `inventory` | the concept list, each entry pointing at a check | the count floor, when a concept disappears |

**The reviewer** gets the artifact and the lane question, and nothing about how it was produced. That
is the fresh-eyes rule from the vendored EGM protocol
([`vendor/elephant-goldfish-model/skills/egm-review/SKILL.md`](../vendor/elephant-goldfish-model/skills/egm-review/SKILL.md)):
a reviewer who watched the work being done reviews the intent, not the result.

Three rules bind all of them, and they are the same three the rest of the gate uses:

1. **A lane is satisfied by a file that exists and a check that fails when it does not.** A paragraph in
   a design doc is not evidence.
2. **Never widen a waiver to close a lane.** A waiver is a claim that the risk does not apply here. If it
   does apply and you cannot do the work, say so; the honest output is a red `assurance` line.
3. **Report the lane you did not do.** `slopbuster assurance` prints all six every time, including the
   ones that were waived months ago and might not be true any more.

## Why this is the right amount

A security product can afford TLA+ because a duplicated execution there is a real incident. Most
repositories cannot, and telling them to adopt it produces paperwork, not safety.

The failure mode this actually prevents is quieter and universal: a project adds a fuzzer in March, it
breaks in June, nobody notices, and the README still says "fuzzed". A classification ledger with
staleness checks catches that on the next run, in every repository, whatever tool the fuzzer was.
