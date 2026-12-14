# Model lane

## Pick one lifecycle

Not the system. One lifecycle, the one whose failure costs the most. "The job is executed twice" or "the
lease is granted to two workers" are the shapes to look for.

## List it before you formalise it

Write the states and the actions in plain prose first. If you cannot, the model is not the problem yet.

- states: what can be true of the entity while nothing is happening
- actions: what a process or a timer can do to it
- invariant: one sentence, and it must be falsifiable. "No two holders of the same lease" is falsifiable.
  "The system is consistent" is not.

## Start absurdly small

Two workers, one queue, one lease, no network. TLC or Quint will explore that exhaustively in seconds. A
model with eight workers and a timeout tree will either not terminate or will prove something you cannot
read.

## Then break it

Before trusting the model, weaken it: drop the invariant, or remove the guard that prevents double
granting, and confirm the checker fails. If it still passes, the model does not express the thing you
believe it expresses.

## Record it

```json
{
  "model": {
    "evidence": ["spec/lease.tla", "spec/lease.cfg"],
    "adapter": "tlc"
  }
}
```

The adapter is whatever checks it. Specular at `vendor/specular/` is the reference for the artifact that
belongs next to a run: `spec/findings.json`, schema version 2, which SlopBuster can read through the
`specular-findings` parse mode. If you produce that file, the findings land in the same score as
everything else, with `affected_code` pointing at the lines the model implicates.

## Boundary

Say what the model does not cover. A model of the lease does not model the storage layer, and a failure
there looks identical from outside.
