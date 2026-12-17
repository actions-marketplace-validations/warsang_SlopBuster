---
name: pipeline-ontology
description: >-
  Write the domain concepts down once and check code against them, so "amount" cannot mean cents in one
  file and dollars in another. Use when a codebase has money, time, units, permissions or state names,
  when `slopbuster pipeline` reports ontology as missing, or when new code adds a value nothing owns.
license: MIT
---

Most real bugs in generated code are not syntax: they are two files disagreeing about what a word means.
`amount` is cents in the ledger and dollars in the invoice. `expiresAt` is a string in one module and a
Date in another. `status` has five spellings across four services. Every one of those compiles.

An ontology is a short file naming each concept, its unit or shape, and the owner, plus rules that make
the code agree with it. It is the cheapest bug-finding capability in the pipeline, and the one most often
skipped because it looks like documentation.

## Step zero: sweep the tree before you name a concept

Do not invent concepts from memory of the file you happen to have open. Read the whole corpus first:

```bash
slopbuster sweep
```

It reads every in-scope source file and prints two lists, with `path:line` evidence. Neither list is a
finding: both are questions, and the command exits 0 whatever the tree contains.

```text
literals  a value written in two files with no invariant owning it
  'draft'             9 file(s)  apps/api/src/order.ts:4, apps/web/src/order.ts:12
  'zero-tolerance'    6 file(s)  packages/score/src/class.ts:21, apps/report/src/score.ts:9

names  a word that carries a unit or a closed set, used in two files
  amount             12 file(s)  packages/ledger/src/entry.ts:31, apps/billing/src/invoice.ts:8
  expiresAt           4 file(s)  services/auth/src/token.ts:12, services/api/src/session.ts:40
```

Walk every row and put it in one of four buckets:

| The row | What it is | Where it goes |
| --- | --- | --- |
| a closed set of values (`'draft'`, `'placed'`) | a state or a category | a concept, plus an invariant that owns the list |
| a unit-bearing name (`amount`, `expiresAt`, `timeoutMs`) | a measure with an implicit unit | a concept, plus a brand or value object |
| a protocol or platform word (`'utf8'`, `'GET'`) | the same everywhere | nothing, and say so when the user asks |
| a value only one file writes | local detail | nothing |

**Ask the user, one question at a time.** A row says where a word is used; it cannot say what the word
means. `amount` is either cents or dollars, and only someone who knows the business can answer. Ask one
question per concept that needs domain knowledge, with the evidence in it — "`amount` is written in
`ledger/entry.ts:31` and `billing/invoice.ts:8`. Is it integer cents, and who owns it?" — and never a
checklist of twelve concepts in one message, because a list gets one lazy answer.

Record the answers in the ontology file. A concept that is still ambiguous is not a concept yet.

## Step one: name the concepts

Write the concepts you would correct a new colleague about, and the ones the sweep surfaced. Twelve is
plenty.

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

An invariant also silences the sweep for the values it owns, which is how you can tell a probed corpus
from an unprobed one.

## Step two and a half: unify the gaps

The sweep names a value used in several files with no owner. There are only two honest answers:

- **One owner.** Declare it, make the other files import it, delete their copy, and list them under the
  invariant so a fourth copy fails.
- **Two concepts, badly named.** `amount` in the ledger is `Cents` and in the invoice is `Dollars`; rename
  one, because sharing a name is what made them look alike.

Leaving the literal in place with no owner is the third answer, and it is the one that produces the next
incident.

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

## Every change: the delta sweep

The ontology is not a setup task. A change is where a new word enters the corpus, and the tree is where
the old spellings of it already live.

After the code exists and before `slopbuster pipeline`:

```bash
slopbuster sweep
```

Then answer, in the change itself:

1. **Does this change introduce a value, a state, a unit or an ID?** Give it an owner and a mechanism, in
   this change. A concept added later never gets added.
2. **Does it write a value that already exists elsewhere?** That is the gap the sweep exists to find: the
   change must import the owner, not restate it. If the two really mean different things, rename one.
3. **Did it add a file to an invariant's `copies`?** Then add it, or the invariant will not see the new
   copy drift.
4. **Did it change one of an invariant's values?** Change the owner, then the copies; `slopbuster check`
   reports the rest by name.
5. **Is a row from the sweep still unanswered because it needs a domain fact?** Ask the user the one
   question, in the change, and record the answer. "Nobody knows what `amount` means here" is a finding
   about the codebase, and it belongs in the change description rather than in silence.

Rows the change does not touch are `not answered in this change`, which is an acceptable answer when it
is written down. Silently skipping the sweep is not, because nothing later can tell the difference.

## Done means

- Every concept in the file has an owner and a unit or a closed set of values.
- Every concept has a mechanism: a brand, a lint rule, or an invariant.
- The check fails when a copy drifts from its owner.
- Every sweep candidate is answered: a concept with an owner, an invariant that owns it, or a sentence
  saying why it is not a concept.
- A change that adds a word, a value or a unit leaves that rule behind in the same change.

## Boundary

An ontology catches disagreement about vocabulary. It cannot tell you the vocabulary is wrong, that
`shipped` should have been two states, or that a concept is missing because nobody named it. That is what
the planning runbook is for.

The sweep has three blind spots worth knowing before you trust its silence: it reads code only, so a unit
written in a markdown table is invisible; it counts names, so `amount` typed `Cents` in one file and
`Dollars` in another still appears as one row until you read the tokens; and it does not look at bare
numeric literals, so a magic number with no name never becomes a candidate.
