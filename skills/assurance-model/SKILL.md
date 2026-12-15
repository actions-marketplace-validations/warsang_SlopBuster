---
name: assurance-model
description: >-
  Adopt or waive the model lane. Use when state survives a restart (queues, leases, retries, job machines),
  when a concurrency bug is suspected, or when the ledger says model is missing or waived.
license: MIT
---

A test drives one interleaving. A durable lifecycle has many, and the ones that lose data are usually the
ones nobody wrote a test for: the retry that arrives after the lease expired, the worker that dies between
claiming and acknowledging.

Read `guide.md` for how to pick the lifecycle, write the model and name the invariant.

## Decide first

Adopt when state outlives a process: a queue, a lease, a retry budget, a job status, anything with a
`pending` that can be observed later.

Waive when nothing survives the call. A tool that reads a tree, scores it and exits has no lifecycle, and
that is a complete answer, not a shortcut.

## When you adopt

The artifact is a model, its config, the invariant written as one sentence, and a command that checks it.

Record it under the `assurance` key, which is where lanes live — a bare `"model": {...}` at the top level
is rejected as an unknown key:

```json
"assurance": { "model": { "evidence": ["spec/lease.tla"], "adapter": "tlc" } }
```

Before adopting, confirm the checker exists and runs in this environment. A `.tla` file nothing executes
satisfies the letter of this lane and none of its point, and the ledger only checks that the file is
there.

## Done means

Breaking the invariant on purpose makes the checker fail, and you watched it fail. A model that passes
because it does not express the invariant is worse than no model, because it reads like proof.

## Boundary

A model proves the model. It says nothing about the code unless you can say, in one line per action, what
code each action stands for. Write those lines down or the model is fiction.

## Set it up

**Any language, TLA+ or Alloy.** Download `tla2tools.jar`, then model the smallest protocol that can lose
data: the queue drain, the lease, the double submit.

```tla
---- MODULE Retry ----
EXTENDS Naturals
VARIABLES attempts, captured, sent

Init == attempts = 0 /\ captured = {} /\ sent = 0
Attempt == attempts < 2 /\ attempts' = attempts + 1
           /\ captured' = captured \union {attempts} /\ UNCHANGED sent
Capture == \E i \in captured : sent' = sent + 1
           /\ captured' = captured \ {i} /\ UNCHANGED attempts

Invariant == sent <= attempts
====
```

`tlc -config Retry.cfg Retry.tla` searches the bounded state space and prints a trace when the invariant
breaks. Check the model in, and check the code still follows it: a test per action, named after it.

**Statecharts first.** If the system has no model yet, do the statechart runbook before this one. The
machine tells you which invariant is worth two hours of TLC.

```json
{
  "model": {
    "evidence": ["spec/Retry.tla", "spec/Retry.cfg"],
    "check": ["java", "-jar", "spec/tla2tools.jar", "-config", "spec/Retry.cfg", "spec/Retry.tla"]
  }
}
```

Trap: a model that passes because the bound was one. Print the number of states explored, and re-run with
a larger bound before believing the result.
