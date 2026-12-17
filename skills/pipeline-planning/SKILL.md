---
name: pipeline-planning
description: >-
  Install the two ends of a change: the protocols that run before code is written, and the loop that closes
  it once the code exists. Use when a repository adopts SlopBuster, when a large change arrives with no
  design record, or when `slopbuster pipeline` reports planning as missing.
license: MIT
---

Everything else in the pipeline judges code that already exists. This capability is the only one that
changes what gets written, and the only one with two ends: the record opened before the first line, and the
same record closed after the last one.

The three protocols do different jobs and are not interchangeable:

- **elephant-goldfish-model** reviews a design with a full-context reviewer and a fresh-eyes reviewer, then
  reconciles the two. It is the only one that catches "this is the wrong feature".
- **ponytail** keeps the change small and forces every deferral to name its ceiling and its trigger. It is
  the only one that stops a speculative abstraction.
- **Specular** turns a claim into evidence: a bug is not real until it is reproduced at the code level, and
  the result is a `spec/findings.json` artifact other tools can read.

## The order, and why it is that order

| Phase | Step | What it can still change |
| --- | --- | --- |
| before code | `egm-review` on the design | the design, including whether to build it |
| before code | `ponytail` on the plan EGM left standing | the size of the change |
| before code | the plan diagram, validated by the user | whether the change is built as drawn |
| after code | `slopbuster pipeline` and `slopbuster check` | whether the machinery is proven |
| after code | `egm-review` on what was built | the implementation the design became |
| after code | Specular reproduces each claim | which findings are real |
| after code | fix, then review again | the last of the blockers |
| after code | the built diagram, shown to the user | what the reviewer sees first |

Ponytail goes before the code because its job is to keep a change small while it is still an intention.
Run on written code it reviews history, which is EGM's work, and EGM does it better. Specular goes after
EGM because reproducing a finding that EGM just removed is work nobody needed.

The diagram is a gate, not a courtesy. The user validates it before the first line of code, and a diagram
they reject goes back to the EGM pass rather than to a redraw, because a picture someone rejects is usually
a design they reject. Silence is not approval: an agent that reads "no objection" as a yes has skipped the
cheapest step in the whole runbook.

## Step one: copy the protocols in

```bash
mkdir -p .agents/skills
cp -r <slopbuster>/vendor/elephant-goldfish-model/skills/egm-review .agents/skills/
cp -r <slopbuster>/vendor/elephant-goldfish-model/agents .agents/
cp -r <slopbuster>/skills/slopbuster .agents/skills/
mkdir -p .agents/skills/specular-findings
cp -r <slopbuster>/vendor/specular/skills/validation-workflow/references .agents/skills/specular-findings/
```

Each of these is a file an agent reads, not a service to run. Keep the boundary the protocol itself
states: a review run in the same context as the work is not an independent review. If no second context is
available, say so in the record rather than calling it a review.

Specular ships here as its findings format, one reference file, not as the whole upstream workflow. The
claim this capability can make is that the artifact lands in the shape the adapter parses; it cannot claim
the upstream model checker ran.

## Step two: open a record for a risky change

A change that touches a schema, a payment, an auth path, a migration, a parser boundary or a retry gets a
short file. One page is enough, and the check only enforces that it exists and has the sections: six of
them, opened before the work and closed after it. A change that renders something fills in the sixth with
the flows it drove.

````markdown
<!-- .planning/2026-03-billing-retry.md -->
## Claim
Retrying a failed charge is idempotent because the provider keys on the idempotency key we send.

## Evidence
- reproduce: charge twice with the same key against the sandbox, one capture
- counter-case: retry after a timeout where the first request did land

## Diagram
- validated by: @warsang, before any code was written
```mermaid
flowchart LR
  A[charge] --> B{retry?} --> C[provider, keyed]
```

## Ceiling and trigger
Shortcut: retry twice with the same key. Replace when the provider ships native retry (their changelog 4.2).

## Walkthrough
- driven: the retry flow from the invoice page, the empty list, and escape on the confirm dialog
- could not drive: the 3-D Secure redirect, no sandbox credential (not run)
- recorded: `.planning/demo/2026-12-17-retry-payment.gif`

## Closing
- EGM, second pass: no Blocker. Two Majors fixed, one recorded as a trade-off below.
- Specular: one finding reproduced, fixed in `src/payments/charge.ts:88`.
- Diagram as built:

```mermaid
flowchart LR
  A[charge] --> B{retry?} --> C[provider, keyed] --> D[settle once]
```
````

## Step three: run the before-code half

1. `egm-review` on the record's Claim and Evidence, before any code exists.
2. `ponytail` on the plan that survived it, so every deferral the plan needs names a ceiling and a trigger.
3. Draw the plan in the `## Diagram` section as Mermaid, show that same diagram to the user, and wait for
   them to validate it. Writing it to the file and saying nothing satisfies the file and not the workflow,
   and so does showing it and starting anyway. Record who validated it in the same section.

## Step four: run the after-code half

1. `slopbuster pipeline` for the capability report, `slopbuster check` for the score. `--tier deep` belongs
   in the nightly job; it is not part of this pass.
2. Walk every flow, button and form the change added, in a real browser, and fill in `## Walkthrough`. A
   flow you cannot reach is a Blocker; a flow you could not drive is `not run`. A green suite is not the
   walk, because the flow that breaks is the one nobody wrote a spec for. The runbook is
   [pipeline-webui](../pipeline-webui/SKILL.md).
3. `egm-review` again, on the diff rather than the design. This is the pass that catches a design nobody
   could have implemented as written.
4. Specular reproduces each surviving claim at the code level and writes `spec/findings.json`.
5. Fix, then review again. Exit when a full pass reports no Blocker. A Blocker that survives the second
   iteration means the fix addressed the symptom: write it under `## Closing` as unresolved with the
   reason, rather than looping until the budget is gone.
6. Record the flow once the code has stopped moving, then fill in `## Closing` with what the loop settled
   and the diagram as built, and show the diagram and the recording to the user. Both diagrams and the
   recording go into the pull request body after they approve them, so review starts from the shape rather
   than the diff, and from the screen rather than a description of it.

A reviewer that did not run is `not run`. Never count it as a pass with no findings.

## Step five: wire the finding format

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

The check asserts seven things: the protocols are present, every `.planning/*.md` has the six sections, a
record with a `## Closing` section carries both fenced `mermaid` blocks, any file there has a ceiling and a
trigger that is not the word "later", a record that was closed names whether its EGM pass was independent,
a record that reached the code names who validated its diagram, and a `## Walkthrough` section that either
names the flows that were driven with the recording, or says in one sentence why the change renders
nothing.

`slopbuster` itself never reads these files. It reports the capability as proven when the evidence paths
exist and this command exits zero, which is why the command has to be written: it is the only part of this
runbook that bites.

## Done means

- The three protocols are in the repository, not in someone's memory.
- A risky change has a one-page record, opened before the code and closed after it.
- The plan diagram was shown to the user and validated by them before the code, and the built diagram after
  the loop. Both are in the pull request body once they are approved.
- A change that renders something names the flows it drove in `## Walkthrough`, or says why it drove none,
  and carries its recording where the reviewer can open it.
- The closing pass reports no Blocker, or the record says which Blocker is unresolved and why.
- A review is run by a context that did not write the change, or the record says it was not.

## Boundary

A planning record is a claim, and this capability checks the claim exists, not that it is true. Truth is
what the fuzz, mutation and model runbooks are for. The value here is that the claim is written down
before the work and closed after it, so the review has something specific to disagree with and the next
reader can see whether it was.

The loop is bounded on purpose. Recurse until a pass reports no Blocker, and stop at the cap: an agent that
loops without one spends an afternoon and reports nothing, which is the failure mode this whole layer is
built against.
