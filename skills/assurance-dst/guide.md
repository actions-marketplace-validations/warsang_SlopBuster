# DST lane

## What has to be fake

- the clock: sleep, timeout, now, and every timer
- the scheduler: which worker runs next, and when it yields
- the network: latency, ordering, duplication, drop

Everything else runs the real code. If you replace the logic too, you are testing the simulator.

## The seed is the deliverable

A run reports its seed. A failure is reproducible with that one number. That is what makes this lane worth
building: without it, a concurrency bug is an anecdote.

## Depth

Count what the simulation actually explored: distinct states, or distinct interleavings, or the fraction of
the fault matrix hit. Set a floor. A scenario that used to explore four hundred states and now explores
three has broken, and no assertion will notice.

This is the same ratchet as everywhere else: record the number, fail below it.

## Start with one

Pick the scenario whose failure would cost the most. Build it. Run it with 32 seeds and a step cap in the
nightly job. Add the second scenario when the first has caught something or been clean for a month.

## Boundary

Write down which faults you model. The list is the honest part of the report: "clock skew and duplicate
delivery, not partitions" tells the reader exactly how much this proves.
