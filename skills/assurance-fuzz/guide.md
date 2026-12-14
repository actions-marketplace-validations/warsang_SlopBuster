# Fuzz lane

## What to feed it

Most parser bugs are not exotic. They are `null` in valid JSON, a number where a string was promised, and
an array where an object was promised. Build the corpus from those first:

- empty string, whitespace, a single character
- `null`, `true`, `[]`, `{}` as complete documents, because all four are valid JSON
- correct JSON with every field the wrong type, and with fields missing
- deeply nested structures, to some bounded depth
- one very large value, and one very long line
- unicode, including astral pairs, and a NUL byte
- bytes that are not text at all

Then add generated input on top. A seeded PRNG gives you reproducible failures; `Math.random` gives you a
test that fails once and never again.

## The assertions

Two assertions, and both matter:

1. It does not throw. A parser that throws on valid JSON takes the whole run down with a stack trace
   instead of a finding.
2. The result has the shape the rest of the program assumes: a boolean outcome, an array of findings, and
   findings with a message and a severity.

A parser that returns `undefined` where a shape was expected fails later, in a place with a worse error
message. Assert the shape here.

## What this lane really found

The first run of this lane in SlopBuster fed `null` to six parsers and two of them crashed, because `null`
is valid JSON and `.runs` on `null` is a TypeError. That code had a strict typecheck and 213 passing tests.
Assertions on the happy path do not cover this, which is the whole argument for the lane.

## Keep it fast

A few hundred inputs per parser runs in under a second. Do not add a corpus that takes minutes; the pull
request suite is not the place for depth.
