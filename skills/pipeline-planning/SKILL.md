---
name: pipeline-planning
description: >-
  Install the three protocols that run before code is written, and keep the artifact each one produces.
  Use when a repository adopts SlopBuster, when a large change arrives with no design record, or when
  `slopbuster pipeline` reports planning as missing.
license: MIT
---

Everything else in the pipeline judges code that already exists. This capability is the only one that
changes what gets written, and it is the cheapest to adopt: three skills, copied into the repository, and
one artifact per risky change.

The three do different jobs and are not interchangeable:

- **elephant-goldfish-model** reviews a design with a full-context reviewer and a fresh-eyes reviewer, then
  reconciles the two. It is the only one that catches "this is the wrong feature".
- **ponytail** keeps the change small and forces every deferral to name its ceiling and its trigger. It is
  the only one that stops a speculative abstraction.
- **Specular** turns a claim into evidence: a bug is not real until it is reproduced at the code level, and
  the result is a `spec/findings.json` artifact other tools can read.

## Step one: copy the protocols in

```bash
mkdir -p .agents/skills
cp -r <slopbuster>/vendor/elephant-goldfish-model/skills/egm-review .agents/skills/
cp -r <slopbuster>/vendor/elephant-goldfish-model/agents .agents/
cp -r <slopbuster>/skills/slopbuster .agents/skills/
```

Each of these is a file an agent reads, not a service to run. Keep the boundary the protocol itself
states: a review run in the same context as the work is not an independent review. If no second context is
available, say so in the record rather than calling it a review.

## Step two: require a record for risky changes

A change that touches a schema, a payment, an auth path or a migration gets a short file. One page is
enough, and the check only enforces that it exists and has the sections.

```markdown
<!-- .planning/2026-03-billing-retry.md -->
## Claim
Retrying a failed charge is idempotent because the provider keys on the idempotency key we send.

## Evidence
- reproduce: charge twice with the same key against the sandbox, one capture
- counter-case: retry after a timeout where the first request did land

## Ceiling and trigger
Shortcut: retry twice with the same key. Replace when the provider ships native retry (their changelog 4.2).
```

## Step three: wire the finding format

Specular's artifact is what makes a reproduction machine-readable. If the project produces findings, write
them where the adapter can read them:

```json
{
  "adapters": [
    {
      "id": "specular-findings",
      "title": "Specular findings",
      "source": "artifact",
      "artifact": "spec/findings.json",
      "parse": "specular-findings",
      "weight": 2,
      "blocking": true
    }
  ]
}
```

## Declare it

```json
{
  "pipeline": {
    "required": ["planning"],
    "planning": {
      "evidence": [".agents/skills/egm-review/SKILL.md", ".planning"],
      "check": ["node", "scripts/check-planning.mjs"]
    }
  }
}
```

The check asserts three things: the protocols are present, every `.planning/*.md` has the three sections,
and any file there has a ceiling and a trigger that is not the word "later".

## Done means

- The three protocols are in the repository, not in someone's memory.
- A risky change has a one-page record with a claim, evidence and a trigger.
- A review is run by a context that did not write the change, or the record says it was not.

## Boundary

A planning record is a claim, and this capability checks the claim exists, not that it is true. Truth is
what the fuzz, mutation and model runbooks are for. The value here is that the claim is written down
before the work, so the review has something specific to disagree with.
