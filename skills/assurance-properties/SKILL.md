---
name: assurance-properties
description: >-
  Adopt or waive the properties lane. Use when code states a law about itself — a monotone score, a
  round trip, a clamp, a partition, a total function over a closed union — or when the ledger says
  properties is missing or waived.
license: MIT
---

A fuzzer asks whether the parser survives. A property asks whether the arithmetic is what the comment
says. Those are different questions, and the second one has an oracle: the law itself.

Read `guide.md` for the laws worth writing down and the domains that make them finite.

## Decide first

Adopt when the code makes a claim in a type, a name or a doc that can be quantified: a score in `[0, 100]`,
a count that may not grow, a partition that must be disjoint, a classifier that must be total, a round
trip that must return its input, a mean that must not depend on order.

Waive only when the project owns no such claim. A tool with a scoring function has one, so this is
rarely true, and a waiver that says "we have tests" is answering the mutation question instead.

## What this lane is not

| Lane | The question | The oracle |
| --- | --- | --- |
| `fuzz` | does it survive hostile input? | none, beyond a shape check |
| `mutation` | would a wrong line fail a test? | the existing suite |
| `properties` | is the stated law true on the **whole domain**? | the law |
| `model` | does the lifecycle hold under interleaving? | the model checker |

If the only property you can write is "it does not throw", it belongs to `fuzz`. If the law needs two
concurrent runs to break, it belongs to `model`.

## When you adopt

Write the law, name its domain, and make the domain finite. Exhaustive enumeration beats a generator
whenever the input space is small, because it needs no seed, no shrinking and no `numRuns`.

Record it as evidence, and as the capability it satisfies:

```json
{
  "assurance": {
    "properties": { "evidence": ["test/properties.test.ts"] }
  }
}
```

```json
{
  "properties": {
    "evidence": ["test/properties.test.ts"],
    "check": ["node", "--test", "test/properties.test.ts"]
  }
}
```

## Set it up

**TypeScript, exhaustive over a small domain.** No dependency, and it fails with the violating cell in
the message:

```ts
for (let count = 0; count <= 24; count += 1) {
  assert.ok(score(count + 1) <= score(count), `the score improved as the count grew to ${count + 1}`);
}
```

**TypeScript, generated.** `npm i -D fast-check` when the domain is too large to enumerate:

```ts
import fc from 'fast-check';

test('a recorded count never grows without a violation', () => {
  fc.assert(
    fc.property(fc.nat(50), fc.nat(50), (recorded, current) => {
      const reported = ratchet(recorded, current).length > 0;
      return recorded >= current ? reported === false : reported === true;
    }),
  );
});
```

**Python.** `pip install hypothesis`:

```python
from hypothesis import given, strategies as st

@given(st.integers(min_value=0, max_value=10**6))
def test_the_score_never_leaves_the_unit_interval(raw):
    assert 0.0 <= score(raw) <= 1.0
```

## Done means

The law has a name, the domain is written next to it, and deleting the test turns `slopbuster assurance`
red. One instance of the bug it was written for, put back, turns it red again.

## Boundary

A property proves the law you wrote, on the domain you named, and nothing else. It cannot tell you the law
was the right one, and an enumeration over six cases in a space of a million proves six cases. Say which
domain when you claim the lane, because "property tested" without one is a slogan.
