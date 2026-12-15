---
name: assurance-dst
description: >-
  Adopt or waive the dst lane. Use when the system has timers, retries with backoff, concurrent workers or
  leases, or when the ledger says dst is missing or waived.
license: MIT
---

The `dst` lane is deterministic simulation testing: it runs the real logic against a fake clock, a fake scheduler and a fake
network, with a seed, so a failure reproduces exactly. It finds the class of bug that a unit test cannot:
two things that were both correct on their own.

Read `guide.md` for the kernel, the scenarios and the depth metric.

## Decide first

Adopt when behaviour depends on time or ordering: timers, backoff, leases, concurrent queues.

Waive when a run has no clock, no scheduler and no network. Then say so, because a reader who cannot see
the code should be able to check the claim.

## When you adopt

A scenario registry, a seeded runner, and a depth metric so a scenario that stops exploring fails instead
of passing quietly. Record the scenario files and the runner as evidence.

## Done means

A seed that reproduces a violation is kept as a fixture. A scenario that explores less than the required
depth fails. Both are in the nightly run.

## Boundary

A simulation is not production. It proves the logic holds under the faults you modelled, and it proves
nothing about the faults you did not.

## Set it up

**TypeScript.** Own the clock and the scheduler with dependency injection, then simulate:

```ts
export function simulate(steps: readonly Step[], seed: number) {
  const clock = new SimClock(seed);
  const net = new SimNetwork(seed, { dropRate: 0.1, reorder: true });
  const ledger = openLedger({ clock, net });
  for (const step of steps) {
    clock.advance(step.advanceMs);
    net.deliver(step.deliveries);
    step.action(ledger);
  }
  return ledger.snapshot();
}
```

**Python.** A `SimClock` of your own plus `freezegun` for the coarse cases:

```python
def test_retry_after_clock_jump(sim):
    worker = Worker(clock=sim.clock, store=sim.store)
    worker.start()
    sim.clock.advance(hours=2)
    assert sim.store.charges == 1
```

The assertion is the invariant, not the sequence: one charge, one row, one audit entry, whoever ran first.

```json
{
  "dst": {
    "evidence": ["test/sim/retry.test.ts"],
    "check": ["npx", "vitest", "run", "test/sim"]
  }
}
```

Trap: a harness that sleeps in real time is a slow test, not a simulation. If the clock is not injected,
the lane is not adopted.
