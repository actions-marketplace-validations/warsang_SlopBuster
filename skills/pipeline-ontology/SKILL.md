---
name: pipeline-ontology
description: >-
  Write the domain concepts down once and check code against them, so "amount" cannot mean cents in one
  file and dollars in another. Use when a codebase has money, time, units, permissions or state names,
  or when `slopbuster pipeline` reports ontology as missing.
license: MIT
---

Most real bugs in generated code are not syntax: they are two files disagreeing about what a word means.
`amount` is cents in the ledger and dollars in the invoice. `expiresAt` is a string in one module and a
Date in another. `status` has five spellings across four services. Every one of those compiles.

An ontology is a short file naming each concept, its unit or shape, and the owner, plus rules that make
the code agree with it. It is the cheapest bug-finding capability in the pipeline, and the one most often
skipped because it looks like documentation.

## Step one: name the concepts

Write the concepts you would correct a new colleague about. Twelve is plenty.

```ts
// ontology/concepts.ts
export const CONCEPTS = {
  Money: { unit: 'integer cents', owner: 'packages/ledger' },
  Instant: { unit: 'ISO 8601 UTC string', owner: 'packages/time' },
  AccountId: { unit: 'uuid v4', owner: 'packages/accounts' },
  OrderStatus: { unit: 'draft | placed | paid | shipped | cancelled', owner: 'packages/orders' },
} as const;
```

```python
# ontology/concepts.py
CONCEPTS = {
    "Money": {"unit": "integer cents", "owner": "app/ledger"},
    "Instant": {"unit": "ISO 8601 UTC string", "owner": "app/time"},
    "AccountId": {"unit": "uuid v4", "owner": "app/accounts"},
    "OrderStatus": {"unit": "draft|placed|paid|shipped|cancelled", "owner": "app/orders"},
}
```

## Step two: turn each concept into a check

A concept with no check is a comment. Three mechanisms cover almost everything:

1. **A branded type or a value object.** TypeScript: `type Cents = number & { readonly __brand: 'cents' }`.
   Python: a `NewType` or a pydantic model. A plain `number` named `amount` cannot be protected; a branded
   one cannot be passed where dollars are expected.
2. **A lint rule for the shape.** Forbid raw numbers on a field named `amount`, forbid `Date.now()` outside
   the time module, forbid a status literal outside the owner file.
3. **An invariant rule.** SlopBuster's SB701 pairs one owner file with copies that must agree:

```json
{
  "invariants": [
    {
      "id": "order-status",
      "owner": "packages/orders/src/status.ts",
      "copies": ["apps/api/src/order-status.ts", "apps/web/src/order-status.ts"],
      "pattern": "'(draft|placed|paid|shipped|cancelled)'",
      "reason": "the status list is defined once and every consumer holds a copy of it"
    }
  ]
}
```

## Step three: prove it runs

The check must fail when the ontology is ignored. A rule that passes on a repository with the concept
deleted proves nothing.

```json
{
  "pipeline": {
    "required": ["ontology"],
    "ontology": {
      "evidence": ["ontology/concepts.ts", "slopbuster.config.json"],
      "check": ["node", "bin/slopbuster.ts", "check", "--rules", "SB701"]
    }
  }
}
```

## Done means

- Every concept in the file has an owner and a unit or a closed set of values.
- Every concept has a mechanism: a brand, a lint rule, or an invariant.
- The check fails when a copy drifts from its owner.

## Boundary

An ontology catches disagreement about vocabulary. It cannot tell you the vocabulary is wrong, that
`shipped` should have been two states, or that a concept is missing because nobody named it. That is what
the planning runbook is for.
