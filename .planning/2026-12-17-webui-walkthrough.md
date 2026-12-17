# The webui capability: a suite, a walkthrough, a recording

## Claim

A web interface is proven three ways, and only one of them is a test. A browser suite covers the flows
somebody wrote a requirement for. An agent that drives every flow and control the change added meets the
flow nobody did. A recording of that flow is what the reviewer sees instead of a paragraph describing the
screen. The suite is regression, the walkthrough is discovery, and the recording is evidence the two
humans can read.

The same change closes a gap in what already exists: the closing diagram is documented as mirrored into
the pull request, and the plan diagram, which is the picture the user actually approved, is not.

## Evidence

- reproduce: a change adds a "Retry payment" button. Delete the walkthrough and the suite stays green,
  because no test asserts the requirement nobody wrote down. Drive the flow once and the button is found
  behind a modal that never closes on an empty list.
- counter-case: a jsdom test asserts the handler fires on click. It passes while the control is
  unreachable, unstyled or covered. jsdom has no layout, so the one class of bug the interface produces is
  the class it cannot see.
- artifact: `playwright.config.ts`, one spec per flow, a demo script that records a flow and writes a gif,
  and the flows driven recorded in the planning record's `## Walkthrough`.

## EGM pass

**Not an independent review.** No subagent dispatch exists in this session, so the phases ran in the same
context as the design. `AGENTS.md` and the vendored protocol both call that `not run` as a Goldfish review,
and this record says so instead of presenting it as one.

- **Blocker, the capability can only prove the harness.** The declared check runs a command over files. It
  cannot see that a person or an agent clicked the flow, and it cannot see a recording. So `webui: proven`
  will mean "the suite exists and passes", never "the interface works", and a runbook that blurs the two
  sells a check that does not exist. The Boundary section has to say it in one sentence.
- **Blocker, the recording needs a home a reviewer can open.** A GIF committed to the tree is permanent
  binary. A relative path in a pull request body resolves against the default branch, so it 404s while the
  change is still on a branch. The head branch's blob URL with `?raw=true` renders and dies when the branch
  is deleted, which is the right trade for a review artifact and the wrong one for a durable demo. Decide
  per project, and write the decision in the record rather than leaving the agent to invent one.
- **Blocker, a browser is an assumption, not a fact.** The whole requirement rests on the agent piloting a
  browser in its own environment. Where there is no browser and no network, the honest output is `not run`,
  and the runbook must make that a legal answer that keeps the change red rather than a green suite
  standing in for a click nobody made.
- **Blocker, scope.** A recording of a backend change is theatre, and a pipeline that demands theatre is
  the pipeline people route around. The requirement binds a change that renders something a person clicks,
  and every other change answers the section with one sentence saying why it has none.
- **Major, two authorities over "does the interface work".** `contract` already owns the field the two
  halves disagree about, `statechart` owns the transitions, and `fuzz` owns the input. `webui` owns what a
  click does and what the screen shows afterwards. The runbook names the seam, or a reviewer cannot tell
  which runbook to edit.
- **Major, the suite will be mistaken for the walkthrough.** If they share a section, an agent runs
  `playwright test`, reads green, and skips the pilot, which is the failure this change exists to fix. Two
  named moments with different jobs, and the loop says which one happens when.
- **Major, jsdom needs a line, not an allowance.** "jsdom is fine if we do not need a browser" is a
  judgement an agent resolves in its own favour every time. The line: routing, network, hydration, focus,
  a download, and a click that has to land on a real element are the browser's; a handler, a prop and a
  render are jsdom's.
- **Major, twenty sentences say twelve.** The count is load-bearing prose in four files and the tool's own
  MCP descriptions, and nothing fails when a list drifts from `PIPELINE_CAPABILITIES`. That drift is the
  class bug this repository writes runbooks about, and it lands here as a test rather than as an edit.
- **Nit, the counting sentences in the planning runbook.** "The check asserts six things" becomes seven,
  and the number is worth keeping exact because it is the only place the record's shape is written down.

## Ponytail pass

- **Cut**: a `slopbuster demo` command, and a `slop_demo` MCP tool. The argv belongs in the runbook, and a
  command that wraps `ffmpeg` is a command nobody runs twice.
- **Cut**: a `webui` rule id. A rule reads files; "this change added a control and no flow spec" needs the
  diff and the pull request, so it would fire on every file that renders and be deleted with the next
  cleanup.
- **Cut**: a Playwright adapter preset. An adapter is a gate on every run, and a browser suite in the fast
  gate is the too-slow check `docs/pipeline.md` warns about. `webui`'s check runs at deep tier, where the
  expensive checks already live.
- **Cut**: screenshot diffing, visual regression, an accessibility lane, and a `demo` block in the config.
  Each is a different capability with its own floor, and none of them is what was asked for.
- **Cut**: a `guide.md` beside the runbook. The method fits in one file, and a second file is a second
  thing to keep true.
- **Kept**: the thirteenth capability with its schema entry and the test that the two lists agree, the
  runbook, the walkthrough step in the four places an agent reads the loop, the recording and gif rule, the
  rule that both diagrams reach the pull request once the user approves them, and two drift tests.

## Diagram

- validated by: the user, who answered **Build as planned** and accepted the recording home. Drawn before
  any code was written, and shown in the conversation rather than only written to this file.

```mermaid
flowchart TD
  subgraph harness[once, per repository]
    A[playwright.config.ts] --> B[e2e: one spec per flow]
    B --> C[scripts/demo.mjs: record a flow, write a gif]
    C --> D{{slopbuster pipeline · webui proven}}
  end

  subgraph change[every change that renders something]
    E[the code] --> F[walk every new flow and control<br/>in a real browser]
    F -->|a flow is broken| G[it is a Blocker, fix it]
    G --> F
    F -->|every flow works| H[EGM, Specular, fix<br/>until no Blocker]
    H --> I[record the flow once<br/>the code has stopped moving]
    I --> J[the gif and the closing diagram,<br/>shown to the user]
    J --> K{the user approves them?}
    K -->|changes requested| I
    K -->|approved| L[the pull request: both diagrams,<br/>the recording, the record]
  end

  D --> E
```

## Ceiling and trigger

Shortcut: the walkthrough is written down as a loop step and a record section, and no command asserts it
happened. Replace when a harness can drive the flow from the change's own diff, which needs a browser and a
diff parser in the gate; blocked by the gate being offline and dependency-free.

## Walkthrough

This change renders nothing, so there is no flow to drive and no recording to make. The runbook it adds is
what a project with a screen follows, and the section stays here so the next reader sees the shape a real
one takes.

## Closing

Built and closed. `webui` is the thirteenth capability, the loop walks before it reviews and records once,
and two drift tests failed on the first draft of this change and on every list that forgets the new name.

```mermaid
flowchart TD
  CAP[src/core/pipeline.ts and types.ts<br/>webui is the thirteenth capability] --> SCH[schema: both enums]
  CAP --> RB[skills/pipeline-webui<br/>the runbook]
  CAP --> DRIFT[test/pipeline.test.ts and<br/>test/skills.test.ts]
  RB --> HARNESS[playwright.config.ts, e2e per flow,<br/>demo.mjs recorder]
  HARNESS --> DEEP{{webui: proven at deep tier}}
  RB --> LOOP[the walk, in AGENTS.md, docs/pipeline.md,<br/>pipeline, pipeline-planning, slopbuster]
  LOOP --> SNAP[src/cli/scaffold.ts<br/>AGENT_SNIPPET rule 9]
  LOOP --> PRD[both diagrams and the recording,<br/>after the user approves them]
  DRIFT --> SNAP
  SNAP --> DEEP
```

What the loop changed in the built change:

| Pass | Finding | Outcome |
| --- | --- | --- |
| EGM 1 | the capability can only prove the harness, never the click | the Boundary section says it in one sentence, and the record carries `## Walkthrough` |
| EGM 1 | a relative path in a pull request body 404s on a branch | the gif is referenced by its branch URL with `?raw=true`, and the trade is written down |
| EGM 1 | no browser in an agent's environment is a fact, not a pass | `not run` is a legal answer in the runbook, the snippet and the loop |
| EGM 1 | twenty sentences said twelve, and nothing failed when a list drifted | two tests: the schema enums equal `PIPELINE_CAPABILITIES`, and the three tables that enumerate them list all thirteen |
| Ponytail | no command, no rule id, no adapter preset, no guide.md | cut before any file existed |
| Specular WEBUI-1 | the dispatcher kept the contract-and-ontology wording, calling a rendered screen a wrong type | the ramp bullet rewritten |
| Specular WEBUI-2 | the recorder saved the video after the browser was gone | `saveAs` before `browser.close()` |
| Specular WEBUI-3 | this record still said the diagram was never validated | the line above |
| Specular WEBUI-4 | the walk named Playwright only, so an agent with a browser tool had no step | the runbook names both routes |
| Check | `heading.test(line)` in a helper read as a test case with no assertion (SB303) | the call is a matcher on a method name, so `exec` replaced it |

The Specular reproduction ran against `spec/findings.json` and turned the gate red at 87.5 with four open
findings, one of them an error, which is what the adapter is for. The artifact was not retained: after the
fixes it holds no open finding, and a resolved-only artifact would report a pass that never happened.
`slopbuster check` is green with the adapter reported under **Not checked**, as it was before.

**The sweep's one row for this change.** `webui` is a shared literal in `src/core/pipeline.ts:19` and
`src/core/types.ts:248`, and the owner is the union in `types.ts`: `CAPABILITY_QUESTIONS` and
`CAPABILITY_ARTIFACTS` are `Readonly<Record<PipelineCapability, string>>`, so a name present on one side and
missing on the other is a compile error rather than a silent hole. Removing the `webui` question and running
`tsc --noEmit` proves it: `Property 'webui' is missing in type ... but required in type
'Readonly<Record<PipelineCapability, string>>'`. The schema and the three tables that enumerate the
capabilities are pinned to the same set by the two new tests. The other 155 rows are older than this change
and this change does not touch them.

**One rule bug found, not fixed.** SB303 matches `\b(?:it|test|specify)\s*\(`, so any `receiver.test(value)`
call inside a test file is read as a test case with no assertion. The class is "a matcher on a method name
rather than on a test declaration", and the fix belongs in `src/rules/tests.ts` with a fixture that fires and
one that stays silent. That is a change to the tool with its own tests, so it is recorded here rather than
appended to a runbook about a capability.

**What was not run.** No browser in this sandbox and nothing rendered by this repository, so the walkthrough
is `not run` for this change and there is no recording; `## Walkthrough` says so in one sentence, which is
exactly the shape a non-rendering change is meant to take. `eslint` and `tsc` were absent until `npm ci` ran
here, so the `tooling` capability reported `broken` for that reason and `proven` afterwards; both report
pass in the final run. `desloppify` is not installed, the deep lanes did not run, and the merge gate reads
GitHub's checks rather than this sandbox.
