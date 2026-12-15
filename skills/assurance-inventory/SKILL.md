---
name: assurance-inventory
description: >-
  Adopt or waive the inventory lane. Use when the project claims coverage of a domain list: rules, formats,
  endpoints, integrations or concepts. Also when the ledger says inventory is missing or waived.
license: MIT
---

A project that handles forty cases claims it handles forty cases. Nothing checks the claim, so it drifts:
one is added without a test, one is removed and the entry stays. This lane makes the list real and the
count enforced.

Read `guide.md` for deriving the list and setting the floor.

## Decide first

Adopt when the code has a registry, an enum or a switch that enumerates things the product claims to
support.

Waive when there is no such list to get wrong.

## When you adopt

The inventory file and a floor equal to the count you cover today. The floor lives *next to the inventory*,
as a key in the same file, because the config schema accepts only `evidence` and `adapter` for a lane, and
a `floor` key there is rejected as invalid. A test asserts the count is at or above it.

Check that before you claim the lane: evidence paths are verified for existence, never for content, so a
lane with evidence but no count check cannot notice a concept being deleted.

## Done means

Adding a concept without an entry fails. Adding an entry with no evidence fails. That is the same
completeness rule as everything else in this tool, applied to the product's own claims.

## Boundary

This counts coverage of claims, not quality of them. Forty entries with forty shallow tests satisfies the
lane and proves very little, which is worth saying out loud in the report.

## Set it up

The ledger is the cheapest artifact in the pipeline and the one that catches the slowest bug: a concept
the project believes it handles, with nothing that checks it.

```json
{
  "inventory": {
    "evidence": ["docs/inventory.md"],
    "check": ["node", "scripts/check-inventory.mjs"]
  }
}
```

`docs/inventory.md` gets one row per concept, and the check asserts each row names a path that exists and
a test that runs:

| Concept | Owner | Covered by |
| --- | --- | --- |
| rate limit | `src/middleware/rate.ts` | `test/rate.test.ts` |
| money | `src/money.ts` | `test/money.test.ts` |
| order status | `src/orders/status.ts` | `test/status.test.ts` |

The check is boring on purpose: parse the table, assert every path exists, and fail on a row whose
"covered by" file does not mention the concept.

Trap: an inventory written once. Every adoption adds a row, and a row with no file is a lie the check can
catch.
