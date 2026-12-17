# Scoring

The score is one number from 0 to 100, computed the same way every time from findings that are not
exempt and not skipped. This page is the exact arithmetic, so a surprising number can be argued with.

## The whole sum, in one picture

Each block below is a section of this page. Read it top to bottom and the number is accounted for.

```mermaid
flowchart TD
  F[finding] --> C{rule class}
  C -->|zero-tolerance| ZT[1, or 0 if it has any finding]
  C -->|budgeted| BU[1 - count / effectiveBudget, floored at 0]
  C -->|advisory| AD[1 - 0.25 x min count 4 / 4, never below 0.75]
  ZT --> SLOP[slop gate: the weighted mean of its rule scores]
  BU --> SLOP
  AD --> SLOP
  PASS[adapter that passes: exit 0, or desloppify above its own minScore] --> AGG[adapter gates]
  FAILAD[adapter that fails, or crashes at 0] --> AGG
  SLOP --> MEAN[score = 100 x weighted mean of the gate scores]
  AGG --> MEAN
  MEAN --> SKIP{a gate skipped?}
  SKIP -->|yes| DENOM[it leaves the denominator and lands in Not checked]
  SKIP -->|no| RATCHET{the ratchet}
  RATCHET -->|below the floor| RED[fail]
  RATCHET -->|below the recorded baseline| RED
  RATCHET -->|a countable finding outside the ledger| RED
  RATCHET -->|none of those| GREEN[pass]
```

## From a finding to a rule score

Every rule declares a **class**:

| Class | Rule score | Used for |
| --- | --- | --- |
| `zero-tolerance` | 1 if it has no finding, 0 otherwise | shapes that are always wrong: suppressions, placeholders, `.only`, empty catches, literal credentials |
| `budgeted` | `1 - count / budget`, floored at 0 | shapes that are acceptable in small numbers: narration comments, duplicated blocks, whitespace noise |
| `advisory` | `1 - 0.25 × min(count, 4) / 4`, so never below 0.75 | signals that inform but must not dominate the score: oversized functions, deep nesting, duplicated literals |

A `budgeted` rule's budget is either **absolute** or **per thousand lines of source**, and the second
form is why the score does not punish a large repository:

```
effectiveBudget = base                                      (absolute)
effectiveBudget = max(1, ceil(base × max(sourceLines, 500) / 1000))   (per-kloc)
```

`sourceLines` counts every in-scope file that is not documentation, including tests.

## From rule scores to a gate score

The `slop` gate scores the weighted mean of its enabled rules:

```
gateScore = Σ(ruleScore × ruleWeight) / Σ(ruleWeight)
```

Rules with weight 0 are ignored. An empty rule set scores 1. Weights are in `src/rules/*.ts` and can be
overridden per repository under `rules.<id>.weight`.

An adapter gate scores 1 when it passes, 0 when it fails. A `desloppify` adapter scores 1 when the
objective score clears that adapter's `minScore`, which is separate from the repository floor because a
different tool measures on a different scale.

## From gate scores to the score

```
score = 100 × Σ(gateScore × gateWeight) / Σ(gateWeight)
```

A **skipped** gate leaves the denominator: a tool that is not installed cannot raise or lower the
score, and it is listed under `Not checked`. A gate that **crashes** stays in the denominator with
score 0, and the verdict fails, because a broken gate must not look like a passing one.

Default weights: `slop` 5, ESLint 3, `tsc` 3, `node --test` 3, desloppify score 2, everything else 1–2.

## The verdict

| Verdict | When |
| --- | --- |
| `fail` | a countable finding is not in the ledger and its severity is `error`; or the ledger has a stale entry; or the score is below `floor`; or the score dropped below the recorded baseline; or a blocking gate crashed; or a blocking gate failed |
| `warn` | the only problems are `warning`-severity findings not in the ledger, a non-blocking gate failure, or a scope under its own floor |
| `pass` | none of the above |

`--strict` turns `warn` into `fail`, for repositories that would rather see it.

Severity is a property of the rule (`src/rules/*.ts`) and can be overridden per repository under
`rules.<id>.severity`. `info` findings never reach the ratchet; they move the score and appear in the
report with `--verbose`.

## The two rules that make it a ratchet

`slopbuster.baseline.json` holds a **score** and a **ledger**:

1. **No regressions.** The score may not fall below `score` (with `tolerance`, default 0.15, which is
   the rounding step of the reported number). Every `(rule, file)` count may not exceed its recorded
   count. A ledger entry whose count exceeds the findings present is **stale** and also fails: a ledger
   that does not match the tree is a ledger nobody is reading.
2. **No floor violations.** The score may not fall below `max(config.minScore, baseline.minScore)`.

The second rule exists because the first one happily locks in bad code. The first exists because the
second one alone lets the score stall forever at exactly the floor.

## Ledger entry or exemption?

Both live in the baseline. They mean different things:

| | `ledger` | `exemptions` |
| --- | --- | --- |
| What it says | "We are living with N of these, and N may go down, never up" | "This finding cannot be acted on here, and here is why" |
| What it needs | a count | a written reason, and a reason cannot be empty |
| Effect on the score | the findings still count | the findings stop counting entirely |
| Typical use | pre-existing debt during adoption | a detector whose own source contains the pattern it detects |

An exemption is the stronger statement, so the tool requires a reason and the JSON refuses to load
without one. An exemption that says "legacy" is a lie the reviewer can see.

## Scope floors

A monorepo can declare scopes:

```json
{
  "scopes": [
    { "path": "packages/core", "minScore": 90 },
    { "path": "packages/legacy", "minScore": 70 }
  ]
}
```

Each scope is scored by running the built-in rules over that scope's files with that scope's own source
line count, so a small, tidy package is not diluted by a large, messy one. Adapters stay repository-wide
because a linter run is a linter run. A scope whose floor is above its score fails the run, and a scope
that matches no source file fails loudly rather than passing silently.

## Worked example

A repository with 4,000 source lines and two findings: one narration comment (SB102, budgeted,
per-kloc 8, weight 1) and one oversized function (SB502, advisory, weight 1). All other rules are clean.

```
budget(SB102)  = max(1, ceil(8 × 4000 / 1000)) = 32
ruleScore(SB102) = 1 - 1/32      = 0.969
ruleScore(SB502) = 1 - 0.25×1/4  = 0.938
gateScore(slop)  = (0.969×1 + 0.938×1 + 1.0×ΣotherWeights) / ΣallWeights
score            = 100 × Σ(gateScore × weight) / Σ(weight)
```

If every adapter passed, the result sits just under 100 and well above a floor of 90: small problems
lower the number without failing the build. A suppression, which is zero-tolerance with weight 4, would
put the same repository under the floor on its own.
