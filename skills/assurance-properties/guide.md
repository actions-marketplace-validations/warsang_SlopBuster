# Properties lane

## The laws worth writing down

Most code carries four kinds of claim, and each one has a shape that is cheap to check:

| Shape | The law | Where it hides |
| --- | --- | --- |
| bounds | the value never leaves `[0, 1]`, `[0, 100]`, `count >= 0` | a score, a percentage, a clamp |
| monotonicity | a better input never gives a worse output | a ratchet, a ranking, a budget |
| partition | every item lands in exactly one bucket, and the buckets cover the set | a classifier, a state machine, a status field |
| totality | every member of a closed union is handled | a `switch` over a union, a `Record<Kind, Handler>` |

`control`, `idempotence` and `round trip` are the other three, and they show up in normalisation,
formatting and parsing. A round trip is the strongest of them: `parse(print(x))` returning a value equal
to `x` catches more than a page of example tests, because it quantifies over everything the printer
accepts.

## Make the domain finite

The reason this lane is adoptable at all is that most decision functions in a codebase take a handful of
enumerated inputs, not a million strings. A classifier that reads a config entry, a filesystem state, a
flag and a subprocess outcome has a few dozen cells, and the whole cross product runs in milliseconds.

Write the domain down as a grid before you write the assertions:

```text
entry      evidence    check    run      exec    required
absent     -           -        -        -       no | yes
evidence   present     yes      yes      ok      no | yes
evidence   present     yes      yes      fail    no | yes
evidence   gone        -        -        -       no | yes
```

Two rules make the grid honest:

- **Normalise the cells you do not use.** If no check is declared, the run flag and the outcome mean
  nothing; pin them, so that two cells differing in one dimension really differ in one dimension.
- **Derive the edges, do not type them.** For each cell, apply each named event and record where the
  state lands. The set of edges the code produces is then a fact about the code, and it can be compared
  with the picture the docs draw.

## Assert the law, not the implementation

A property that restates the code in the test passes forever. The properties that earn their place are the
ones that would fail if the code were rewritten into a different but valid shape:

```ts
if (status === 'satisfied') {
  assert.ok(evidenceExists, `${lane} is satisfied while its evidence is gone`);
}
```

That sentence is not in the implementation. It is the claim the implementation is supposed to make, and it
fails the moment the two disagree.

## What this lane found here

The first exhaustive pass over SlopBuster's own pipeline machine found two disagreements between the code
and its documentation. A capability with a declared check reported `scaffolded` when the run did not
execute the check, a state the picture in `docs/pipeline.md` had no arrow for. And a lane whose evidence
file was gone was still counted under `satisfied`, so the summary line said `3 with evidence` while
stderr carried the stale path. Both had passing tests; both were example-shaped.

That is the ordinary result of adopting this lane, and it is why the artifact is a *grid* rather than one
more example: an example test asks "does this case work", and the grid asks "is there any case at all".

## Keep it running in the pull request

Exhaustive enumeration over a small domain is a unit test, so it belongs in the fast gate, not in
`--tier deep`. If a domain is too large to enumerate, shrink it with a normalising abstraction — a
representative per equivalence class — before reaching for a generator, because a generator with a hundred
runs is a weaker claim than an enumeration of twelve cells and it costs more to debug.

Put the model check, the mutation run and anything with a subprocess in `deep`. Property tests over pure
functions stay fast enough that people run them.
