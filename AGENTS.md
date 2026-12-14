# Agent rules for this repository

These rules bind automated agents and the people directing them. They sit on top of
`docs/principles.md`; where they disagree, this file wins for agent behaviour.

## Run the gate before you claim anything works

```bash
node bin/slopbuster.ts check
```

Paste the real output. `not run` is an acceptable answer; "should work" is not. A scoped run
(`--rules SB301`) is a scoped run: never present it as the full gate.

## Do not merge a pull request before its checks are green

```bash
node bin/slopbuster.ts merge-gate
```

It reads the pull request's check rollup and fails unless every name listed in `requiredChecks` is
green. Never report a pull request as ready by reasoning about the workflow file: the gate checks what
the checks actually reported, not what the YAML intends.

## Answer a deep-risk lane, do not quietly skip it

```bash
node bin/slopbuster.ts assurance
```

Six lanes — mutation, fuzz, model, dst, chaos, inventory — each needs evidence that still exists, or a
waiver of at least one real sentence. Never widen a waiver to close a lane: if the risk applies and you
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
