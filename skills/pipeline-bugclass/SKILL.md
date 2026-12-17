---
name: pipeline-bugclass
description: >-
  Turn one finding into a gate against the whole class of bug it belongs to. Use when SlopBuster, an
  adapter, a deep lane, EGM, Specular or a production incident reports a bug, and the same shape may exist
  somewhere else in the tree.
license: MIT
---

A check reports an instance. An incident reports an instance. Neither reports the twenty other places the
same mistake is written, and fixing the one in front of you is how a codebase accumulates a bug per week
with a fix per week to match.

The move is always the same: name the class, hunt every instance, fix them together, then leave behind
something that fails on the next one. A check that caught this instance and cannot catch its sibling is a
search box, not a gate.

## Step one: name the class

Write one sentence with a quantifier in it. Not the file, not the line: the shape.

- "Every parser that indexes into a match array assumes a capture group."
- "Every route that reads a body before it checks auth."
- "Every place that formats money with `toFixed` instead of the ledger's formatter."
- "Every retry that is not idempotent."

If you cannot write that sentence, you have an instance and not a class. Fix the instance, say in the
change that it is an instance, and stop: inventing a class from one sighting produces a rule that fires on
nothing and is deleted in a month.

## Step two: hunt every instance

Mechanical, whole tree, every language and every generated client:

```bash
rg -n 'toFixed\(' src/ packages/ apps/
slopbuster sweep            # when the class is a word, a unit or a value with no owner
slopbuster check --rules SB701   # when the class is a copy that drifted from an owner
```

Write the list down in the change: file, line, and the sentence from step one. The list is the deliverable
that proves the class was searched rather than guessed. "I looked for others" is not a list.

Three places a hunt usually misses, and each one has produced a second incident:

- **The other half of a contract.** A validator fixed on the server, with the client's copy of the rule
  untouched.
- **The generated or vendored copy.** Which is why the fix belongs in the generator or the owner, not in
  the output.
- **The test fixtures.** A fixture that encodes the bug will keep the bug alive after the fix, and it will
  pass.

## Step three: plan the fix

- **Fix the class in one change** when the instances are few and the same fix applies. One change means one
  review, one verification, one thing to revert.
- **Fix the class and ratchet the rest** when there are hundreds. An allowlist file listing the remaining
  instances, a check that fails on any path outside it, and a count that only goes down. Never a comment,
  never a TODO, and never "we will be careful": that is a plan to have the same incident again.
- **Fix the cause, not the symptom.** If twenty call sites pass the wrong unit, the missing owner of the
  unit is the bug and the twenty are consequences. The ontology runbook is where that fix lives.

## Step four: land the gate

Cheapest mechanism that fails on the next instance, in this order:

| Mechanism | Use it when | Where it lives |
| --- | --- | --- |
| a project rule with a command adapter | the shape is decidable by a script you can write in ten minutes | `pipeline-policy` |
| an invariant (SB701) | the class is "this fact has one owner and the copies disagree" | `invariants` in `slopbuster.config.json` |
| a scoped floor | the class concentrates in one directory worth scoring harder | `scopes` in `slopbuster.config.json` |
| a deep lane | the class is a risk, not a string: a wrong line, a hostile input, an interleaving, a missing dependency | `assurance-mutation`, `assurance-fuzz`, `assurance-model`, `assurance-dst`, `assurance-chaos` |
| a new lane in SlopBuster itself | the risk fits none of the six | propose it upstream; a new lane is a change to the tool, never a new key in one config |

A project rule lands with both halves, or it is a paragraph:

```json
{
  "adapters": [
    {
      "id": "money-format",
      "title": "money is formatted by the ledger, never by toFixed",
      "detect": ["file:scripts/check-money-format.mjs"],
      "command": "node",
      "args": ["scripts/check-money-format.mjs"],
      "parse": "stream",
      "pattern": "^(?<file>[^:]+):(?<line>\\d+):\\s+(?<message>.+)$",
      "weight": 3,
      "blocking": true
    }
  ]
}
```

The script carries a fixture with an instance that must fire and one that must stay silent, which is the
same contract as every built-in rule.

## Step five: prove the gate kills the class

Put one instance back and watch the new check go red. Not "the fixture fires": the original bug, or its
exact shape, reintroduced in a real file.

A gate that stays green on the bug it was written for is worse than no gate, because the next reader trusts
it. If it stays green, the check is wrong, and the fix starts again at step four.

## Step six: record it

- A row in the inventory: the concept, the owner, the check that covers it.
- One sentence naming the bug the rule prevents, next to the rule.
- In the change description: the class sentence, the hunted list, the gate, and the reintroduction that
  proved it.

## Done means

- The class has a one-sentence name with a quantifier, and the change repeats it.
- Every instance the hunt found is fixed, ratcheted, or explicitly recorded as out of scope with a reason.
- A check fails when one instance is reintroduced, and the change shows that it did.
- The gate is in a lane or a rule that already exists, or a lane is proposed upstream.

## Boundary

This does not make the class disappear, and it does not promise the hunt was exhaustive: a class named
from one sighting is a guess, and a grep proves what it searched, not what exists. It also cannot tell you
the rule is right — a rule that fires on healthy code teaches people to route around the gate, and gets
deleted with the next cleanup. Retire a class rule the first time it is wrong twice.
