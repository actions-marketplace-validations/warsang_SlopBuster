---
name: pipeline-policy
description: >-
  Express this project's own rules in config, with a fixture proving each one fires. Use when a team has
  argued about the same convention twice, when a rule belongs to one repository rather than the tool, or
  when `slopbuster pipeline` reports policy as missing.
license: MIT
---

The 24 built-in rules are the shapes every codebase fails at. This capability is for the ones only your
codebase fails at: "every route declares its auth", "no migration drops a column in the same release that
stops writing it", "the status list lives in one file".

The test of a policy is whether it fires. A convention in a document is a preference, and a preference is
what the next agent overrides.

## Three mechanisms, cheapest first

**1. An invariant.** One owner file, the copies that must agree, and a regex that defines agreement.

```json
{
  "invariants": [
    {
      "id": "plan-quota",
      "owner": "packages/billing/src/plans.ts",
      "copies": ["apps/api/src/plans.ts", "apps/web/src/plans.ts"],
      "pattern": "'(free|pro|team|enterprise)'",
      "reason": "a plan added on one side and not the other is a support ticket every time"
    }
  ]
}
```

**2. A scoped floor.** Rules can be stricter in the place that matters.

```json
{
  "scopes": [
    { "path": "packages/ledger", "minScore": 98 },
    { "path": "apps/docs", "minScore": 0 }
  ]
}
```

**3. A command of your own.** When the rule is a script, keep it a script and give it an adapter. Do not
teach the linter a new trick.

```json
{
  "adapters": [
    {
      "id": "route-auth",
      "title": "every route declares auth",
      "detect": ["file:scripts/check-route-auth.mjs"],
      "command": "node",
      "args": ["scripts/check-route-auth.mjs"],
      "parse": "stream",
      "pattern": "^(?<file>[^:]+):(?<line>\\d+):\\s+(?<message>.+)$",
      "weight": 3,
      "blocking": true
    }
  ]
}
```

## Every rule gets a fixture

A rule without a failing example is a rule that may never have fired. Keep both halves next to it:

```js
// scripts/fixtures/route-auth.json
{
  "fires": ["apps/api/src/routes/public.ts"],
  "silent": ["apps/api/src/routes/health.ts"]
}
```

The check runs the script against the fixtures and asserts the first list is reported and the second is
not. That is the difference between a policy and a paragraph.

## Declare it

```json
{
  "pipeline": {
    "required": ["policy"],
    "policy": {
      "evidence": ["slopbuster.config.json", "scripts/check-route-auth.mjs"],
      "check": ["node", "scripts/check-policy.mjs"]
    }
  }
}
```

`check-policy.mjs` runs each project script against its fixtures, then runs `slopbuster check` and asserts
the invariants are current.

## Done means

- Each project rule names the bug it prevents, in one sentence.
- Each rule has a case that fires and a case that stays silent.
- Deleting the rule makes the fixture check fail.

## Boundary

Policy is judgement written down. It does not become correct by being enforced, and a rule that everybody
disables is worse than no rule: it teaches people that config is theatre. Retire a rule the first time it
is wrong twice.
