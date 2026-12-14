# Inventory lane

## Derive the list, do not invent it

The inventory must come from the code, or it becomes fiction the day someone forgets to update it:

- the registry or map that the dispatch reads
- the enum in the schema
- the switch over format or protocol names
- the list of endpoints in the router

Enumerate it mechanically, write it to a file, and commit that file. Then a diff shows a concept appearing
or disappearing.

## One entry, one pointer

```json
{
  "rules": [
    { "id": "SB101", "evidence": "testdata/rule-fixtures.json" },
    { "id": "SB102", "evidence": "testdata/rule-fixtures.json" }
  ]
}
```

Every entry points at something checkable. An entry pointing at a document is a claim; an entry pointing at
a test that fails when the case is removed is coverage.

## The floor

Set it to the current count and ratchet it up. If the count can fall, the lane is decorative.

## In this repository

The equivalent is `testdata/rule-fixtures.json`: every rule has a fixture that must fire and a negative
that must stay quiet, and `test/rule-coverage.test.ts` fails when a rule has no pair. That is this lane,
implemented against the tool's own concept list.

## Boundary

A count is not a quality measure. Say how deep the average entry goes, or the number will be read as more
than it is.
