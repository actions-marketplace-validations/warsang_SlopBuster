---
name: assurance-fuzz
description: >-
  Adopt or waive the fuzz lane. Use when the code accepts input from outside itself, when a parser or
  config loader is added or changed, or when the ledger says fuzz is missing or waived.
license: MIT
---

Every parser this project owns is a place where hostile input arrives. The question is not whether it
handles the happy path, which the tests already show, but whether it survives the rest.

Read `guide.md` for the corpus and the seed discipline.

## Decide first

Adopt when any code reads something it did not construct: config files, tool output, network payloads,
filenames, command output.

Waive only when nothing crosses the boundary, which for a real tool is almost never true.

## What counts as a parser

Anything that turns bytes into a value: adapters for tool output, config loaders, manifest readers,
report artifacts, glob and pattern compilation, and the source scanner. Not "any function that takes a
string".

Two of them have deliberately *opposite* contracts, and the difference is the whole skill:

- **Forgiving parsers** (tool output, reports) must never throw. They return a finding or an empty result,
  because a crash takes the run down with a stack trace instead of a report.
- **Strict parsers** (config, manifests) must throw a typed error on nonsense. Silently accepting a broken
  config is worse than refusing it.

So the assertion is not "it does not throw". It is: a forgiving parser never throws, a strict parser
throws only its own error type and never a `TypeError`, and both always return or raise a shape the caller
can use.

## When you adopt

One test per boundary, driven by a corpus and a seeded generator. No fuzzing library is required, and a
library that needs a daemon is a liability here.

Record it as evidence:

```json
{ "fuzz": { "evidence": ["test/hostile-input.test.ts"] } }
```

## Done means

Deleting the test makes `slopbuster assurance` red. A parser that throws on `null` fails the suite.

## Boundary

This proves the parser does not crash and does not silently pass. It does not prove the parser interprets
anything correctly. Correctness needs an oracle, which is a different artifact.

## Set it up

**TypeScript.** `npm i -D fast-check`, and write the property next to the parser, not in a separate tree:

```ts
import fc from 'fast-check';
import { parse } from '../src/parse';

test('parse never throws on arbitrary input', () => {
  fc.assert(
    fc.property(fc.string(), (input) => {
      const outcome = parse(input);
      expect(outcome.kind === 'ok' || outcome.kind === 'error').toBe(true);
    }),
    { numRuns: 500 },
  );
});
```

**Python.** `pip install hypothesis`:

```python
from hypothesis import given, strategies as st

@given(st.text())
def test_parse_never_raises_on_arbitrary_text(text):
    outcome = parse(text)
    assert outcome.kind in {"ok", "error"}
```

The property that matters is an invariant, never "does not crash": totals stay non-negative, a round trip
returns the input, an error result carries a position inside the input.

```json
{
  "fuzz": {
    "evidence": ["test/parse.property.test.ts"],
    "check": ["npx", "vitest", "run", "test/parse.property.test.ts"]
  }
}
```

Trap: a fuzzer over generated data instead of arbitrary bytes tests the generator. Feed it hostile text.
