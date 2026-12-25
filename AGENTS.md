# Agent rules for this repository

These rules bind automated agents and the people directing them. They sit on top of
`docs/principles.md`; where they disagree, this file wins for agent behaviour.

## Run the gate before you claim anything works

```bash
node bin/slopbuster.ts check
```

Paste the real output. `not run` is an acceptable answer; "should work" is not. A scoped run
(`--rules SB301`) is a scoped run: never present it as the full gate.

## Run the loop, not only the gate

The gate scores the code in front of it. It cannot tell you the design was wrong, and it cannot tell you
the design survived contact with the code. A risky change — a schema, a payment, an auth path, a
migration, a parser boundary, a retry — runs the loop, and the loop has two phases:

```text
before code   egm-review -> ponytail on the plan -> the plan diagram, validated by the user
after code    slopbuster sweep -> slopbuster pipeline -> slopbuster check
              -> walk every new flow in a browser -> egm-review
              -> Specular -> fix -> egm-review again
closing       the recording, the built diagram and the gif, approved by the user,
              then into the pull request
```

Recurse until a full pass reports no Blocker. A Blocker that survives the second iteration means the fix
addressed the symptom: write it into the change's planning record as unresolved with the reason instead of
looping. A reviewer that did not run is `not run`, never "no findings".

Both diagrams are shown in the conversation and kept in `.planning/<date>-<slug>.md` — `## Diagram` before
the code, `## Closing` after the loop — and both are mirrored into the pull request once the user has
approved them, so review starts from the shape rather than the diff. The plan shows what was agreed and the
closing one shows what the code became; the difference between the two is usually the most interesting line
in the review. Nothing enters a pull request body that the user has not seen, because that body is written
for the one reader who was not in the conversation.

The plan diagram is a gate. Write no code until the user has validated it, and record who did in the
`## Diagram` section. A diagram they reject goes back to the EGM pass: a picture someone rejects is usually
a design they reject. Silence is not approval.

The protocols are vendored rather than paraphrased, so read them where they are:
`vendor/elephant-goldfish-model/skills/egm-review/SKILL.md`,
`vendor/ponytail/skills/ponytail-debt/SKILL.md`, and Specular's finding format at
`vendor/specular/skills/validation-workflow/references/findings-json-format.md`. A review run in the same
context as the work is not an independent review; say that plainly instead of presenting it as one.
[docs/pipeline.md](docs/pipeline.md#the-loop-around-the-fourteen) is the full description.

## Walk the flow you built, and record it

A change that renders something is not verified by a green suite. Drive every flow, button and form it added
in a real browser before you claim it works, and record the flow once the code has stopped moving:

- **Every new control, clicked once.** A flow you cannot reach is a Blocker, not a note for later.
- **jsdom is for what has no layout**: a handler, a prop, a render. Routing, a request, hydration, focus, a
  download and a click that has to land on a real element belong to the browser.
- **No browser is `not run`, never a pass.** Say which flow you could not drive and why. A green suite is not
  an answer, because the flow that breaks is the one nobody wrote a spec for.
- **The recording goes into the pull request**, under `.planning/demo/<date>-<slug>.gif` and referenced by
  its branch URL with `?raw=true`, because a relative path in a pull request body resolves against the
  default branch and 404s.

[skills/pipeline-webui/SKILL.md](skills/pipeline-webui/SKILL.md) is the runbook: the harness, the order to
walk in, the recorder and the size cap. The flows you drove go in the record's `## Walkthrough`, so the next
reader sees what was verified and what was `not run`.

## Do not merge a pull request before its checks are green

```bash
node bin/slopbuster.ts merge-gate
```

It reads the pull request's check rollup and fails unless every name listed in `requiredChecks` is
green. Never report a pull request as ready by reasoning about the workflow file: the gate checks what
the checks actually reported, not what the YAML intends.

## Answer the sweep before you claim the change is finished

```bash
node bin/slopbuster.ts sweep
```

It reads the whole tree and prints, with `path:line`, the values this change shares with files it did not
touch, the unit-bearing names nobody has pinned down, and the signal each risk lane can see. Every row is
a question, so the command always exits 0: the work is the answer, not the exit code.

- **A value or a name your change introduced, or now shares.** Give it an owner — a concept, a branded
  type, an invariant — in the same change. A concept added later never gets added.
- **A waived lane that still has signals.** Re-read the waiver against the code. If the risk arrived, the
  waiver owes evidence or debt; if it did not, sharpen the sentence so it names the signal it dismisses.
- **A row the change does not touch.** `not answered in this change` is a real answer when it is written
  down. Skipping the sweep silently is not, because nothing later can tell the difference.

`docs/sweep.md` is the full description, and `skills/pipeline-ontology/SKILL.md` carries the concept work
that follows from it.

## A finding is a class, not an instance

Every rule, adapter, lane and review in this repository reports an instance. Before fixing it, name the
class in one sentence with a quantifier, hunt every other place it is written, fix them together, and land
a check that fails on the next one. Then prove it: put one instance back and watch the new check go red. A
gate that stays green on the bug it was written for is worse than no gate.

The gate goes into a mechanism that already exists — a project rule with a fixture, an invariant, a scoped
floor, or the lane whose risk it is. A new lane is a change to this tool, not a key in one config. The
runbook is `skills/pipeline-bugclass/SKILL.md`.

## Answer a deep-risk lane, do not quietly skip it

```bash
node bin/slopbuster.ts assurance
```

Seven lanes — mutation, fuzz, properties, model, dst, chaos, inventory — each needs evidence that still
exists, or a waiver of at least one real sentence. Never widen a waiver to close a lane: if the risk applies and you
cannot do the work, the honest output is a red line. Deep checks run with `--tier deep`, never in the
pull-request gate, because a check too slow to run is a check that gets deleted.

## Do not add a suppression

`eslint-disable`, `@ts-ignore`, `@ts-nocheck`, `# type: ignore`, `# noqa`, `prettier-ignore`,
`NOLINT` and `.skip` are findings, not escapes (SB301, SB302). The gate re-reads them as violations,
so a suppression makes the run redder, not greener.

**Fix the violation.** If the code genuinely cannot satisfy a rule, say so in the PR with the rule id,
the `path:line`, what you tried, and the smallest code shape that would remove the need. Only then may
the maintainer accept it in `slopbuster.baseline.json`.

## Do not touch the baseline to make a gate green

`slopbuster.baseline.json` is the record of debt the maintainers accepted. Never raise a count, never
add an entry, never run `slopbuster baseline`. Re-baselining is a maintainer decision made in a commit
that accepts the debt, with the reason in the message.

`slopbuster baseline --prune` after removing a finding is welcome and needs no approval, because it
only lowers numbers.

## No placeholder code

`// ... existing code ...`, `// your code here`, `// implementation omitted` and a bare `...` fail
(SB101). They read as if the work is finished and behave as if it is not.

## No comments that narrate the edit

A comment explains why, not what the diff did (SB102). Put history in the commit message, the reason in
a doc, and the behaviour in a name or a test.

A deferral must name its ceiling and its trigger:

```
// shortcut: linear scan over every row, add an index past ten thousand
// TODO(alice): replace when the v2 endpoint ships, blocked by #412
```

A bare `TODO` fails (SB104).

## A test without an assertion is not a test

No `.only`, no `.skip`, no `expect(true).toBe(true)`, no test case whose body never asserts
(SB302–SB304). If a test cannot pass, delete it and record the gap as a deferral, or fix the code.

## Stay inside the change

Do not reformat, do not tidy while you are here, do not revert work you did not write, and do not split
a cohesive change to slip under a size limit. If a task implies a larger change, say so and ask.

## Say what you did not check

Every report ends with what you could not run. SlopBuster prints that list itself under **Not checked**;
keep it, do not trim it out of a summary.
