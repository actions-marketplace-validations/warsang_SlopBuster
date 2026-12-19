# README rewrite: shorter, plainer, same facts

## Why

`README.md` is 597 lines and 29 KB. A reader who arrives from npm or GitHub wants to know what the tool
does, how to start it, and what the twelve capabilities are. The current page opens with four paragraphs
of argument, repeats the command list twice, carries four diagrams, and spends about half its length on
two narrative essays (the corpus sweep and the field run). The claims are good; the length hides them.

The rewrite targets three things and nothing else:

- **Length.** 597 lines to under 200, without dropping a checkable fact that no other page carries.
- **Plainness.** Short sentences in the active voice, one instruction per sentence, the same term for the
  same thing. ASD-STE100 habits applied at roughly 60 percent: the rules on sentence length, voice and
  consistent vocabulary hold, while technical terms and the odd longer sentence stay legal.
- **No em-dashes, no AI-writing tells.** No "not X but Y" antithesis, no rule-of-three padding, no
  rhetorical question openers, no emoji, no vocabulary from the common list (`delve`, `seamless`,
  `crucial`, `testament`, `robust`).

## EGM pass

**Not an independent review.** No subagent dispatch exists in this session, so the phases ran in the same
context as the design work. Per `vendor/elephant-goldfish-model/skills/egm-review/SKILL.md` and
`AGENTS.md`, that is `not run` as a Goldfish review, and it is recorded here instead of presented as one.

- **Blocker, deleted authority.** A claim removed from the README has to live on another page, or the repo
  starts disagreeing with itself. Every cut is checked against `docs/`, and a fact with no other home
  stays as one line.
- **Blocker, diagram contract.** `test/docs.test.ts` requires `README.md` to carry a mermaid diagram, with
  every edge node defined and no diagram body repeated in another file. The rewrite keeps one diagram and
  it is unique to this page.
- **Blocker, commands that do not run.** The page shows two install paths (checkout and npm) and the
  options differ. Each example must name the path it belongs to, and `node bin/slopbuster.ts` stays the
  checkout form.
- **Major, the honest pitch.** The rules find shapes, the lanes find broken behaviour. Cutting the
  essays must not leave a page that reads as "a linter that proves correctness".
- **Major, the field run.** The 586-finding measurement is the strongest honesty signal on the page: its
  own rules were about 15 percent noise. It shrinks to a short block, and it does not disappear.
- **Major, two readers.** A human evaluates in the first screen; an agent reads for commands and rule ids.
  Both need the quick start, the states and the exit codes.
- **Nit, house furniture.** Logo, CI badge, MIT link and the Merovea attribution stay.

## Ponytail pass

- **Cut**: three of the four diagrams. One flowchart carries the loop; the CLI question tree, the score
  pipeline and the MCP sequence add words rather than answers.
- **Cut**: the corpus sweep section, to four lines plus `docs/sweep.md`.
- **Cut**: the "what each runbook puts in place" table, to one sentence plus `skills/`.
- **Cut**: the per-command prose about `setup`, to two lines and the two flags.
- **Cut**: the duplicated command blocks, to one table with the checkout and npm forms side by side.
- **Cut**: the vendored-formats section, to three bullets plus the `upstream` command.
- **Cut**: the exit-code table's companionship prose, and the licence paragraph's second sentence.
- **Kept**: the twelve-capability table, the six states, the rules table with its families, the adapter
  shape, the score and its four numbers, the skills and MCP tables, the field run, the known limits, the
  docs index.

## Diagram

Drawn before the edit. Validation is recorded below.

```mermaid
flowchart TD
  subgraph now[README.md today · 597 lines]
    N1[four paragraphs of argument]
    N2[four diagrams]
    N3[two narrative essays]
    N4[command list, twice]
    N5[twelve capabilities, states, rules, agents, docs]
  end

  subgraph next[README.md after · under 200 lines]
    M1[one paragraph: what it is]
    M2[one diagram: the loop]
    M3[quick start: checkout and npm]
    M4[capabilities, states, rules, score]
    M5[agents: skills and MCP]
    M6[field run, known limits, docs index]
  end

  N1 --> M1
  N2 --> M2
  N4 --> M3
  N5 --> M4
  N5 --> M5
  N3 --> M6
```

## Loop

1. `egm-review` on the plan (above).
2. `ponytail` on the plan (above).
3. Diagram validated by the user.
4. Rewrite `README.md`.
5. `node bin/slopbuster.ts check` and `node --test`.
6. `egm-review` on the result, then Specular's findings pass on what it leaves.
## Closing

**The plan gate went unanswered.** The diagram above was shown and the validation question timed out with
no answer, so nothing here claims approval. The rewrite went ahead on the strength of the request itself
("shorter, straight to the point"), and it sits on a branch behind a draft pull request so the cut can be
rejected without cost.

**Not an independent review, again.** The second EGM pass ran in the same context as the edit, for the
reason recorded above: `not run` as a Goldfish review.

Result: 597 lines and 29.7 KB to 350 lines and 18.3 KB. Three of the fifteen commands lost their own
paragraph; four diagrams became one.

## EGM pass, after the edit

- **Blocker, a fact with no home.** The preset list was replaced with a pointer to `docs/gates.md`, which
  documents the adapter shape and parse modes but never names the 15 presets. The list is back in the page.
- **Blocker, `--prune` dropped.** It survived nowhere in `docs/`; `AGENTS.md`, `CONTRIBUTING.md` and the
  CLI help carried it, which is not where a reader of the README looks. One clause restored.
- **Blocker, the fixtures caveat dropped.** "A credential rule fires on a scanner's test data" was a
  user-facing limit with no other home. It is in Known limits now.
- **Major, comprehension.** The page opened with "twelve capabilities" and defined the term 130 lines
  later. The intro now says what one is.
- **Major, a heading that promised four and delivered eight.** "One engine, four answers" now leads with
  the sentence that ties the diagram to the command table.
- **Nit, a comment column off by one** in the `setup` block.

## Specular pass

`not run`. Specular needs Java and TLC, neither is present in this sandbox, and no `spec/findings.json`
artifact exists to read. The adapter reports it under **Not checked**, and that line is kept in the
verification below rather than dropped from the summary.

## Verification

```text
node --test "test/**/*.test.ts"   331 tests, 331 pass
node bin/slopbuster.ts check      score 100.0 / 100, floor 90, Verdict PASS
node bin/slopbuster.ts upstream   every vendored file matches the commit it was copied from
```

Re-run after the rebase below; the count moved from 320 to 331 because `main` gained tests in #5 and #8.

Not checked: `eslint` and `tsc` are not installed in this sandbox, `desloppify` is absent, Specular is
`not run` as above, and `chaos-faults` is a deep-tier check.

## Observed, not fixed

`skills/pipeline-tooling/SKILL.md` says "The presets that ship with 0.1.0 are `eslint`, `tsc`,
`node-test`, `desloppify-scan`, `desloppify-score`, `specular-findings` and `chaos-faults`".
`src/core/adapters.ts` ships 15, and the version is 0.2.0. The README says 15. That disagreement predates
this change and belongs in a separate one.

## Conflict resolution, after the rebase

The branch was cut from `1603fb1`. Two later merges touched `README.md`: #5 added the `webui` capability and
the browser walkthrough, #8 fixed what its second review pass found. The rewrite had deleted every line those
two changed, so the rebase conflicted across eight hunks.

The cut is kept. What `main` added since the base is folded back into it, because a rewrite that silently
reverts another change is not a shorter document, it is a wrong one.

```mermaid
flowchart TD
  A[PR branch: the rewrite<br/>one diagram, plainer prose] --> M[merged README]
  B[main since 1603fb1<br/>#5 webui and walkthrough, #8 snapshot caveat] --> M
  M --> C{carried?}
  C --> C1[twelve to thirteen, in 11 places]
  C --> C2[a webui row, and the lane split six / seven]
  C --> C3[the browser walk and the recording, in the loop paragraph]
  C --> C4[the sweep sample is a snapshot]
  C --> C5[#the-loop-around-the-thirteen, the anchor main renamed]
  M --> D[docs.test.ts: one diagram, valid, owned once]
```

- **Count.** `twelve` became `thirteen` in the intro, the quick-start comment, the command table, the
  heading, the loop paragraph, the skills table, the MCP tool table, the field run, and the docs index. The
  capability table had 12 rows and now has 13.
- **The lane split.** `webui` is one of the seven early capabilities, so "the other six" became "the other
  seven". Left alone it would have contradicted the row added above it.
- **The walkthrough.** One sentence, because the loop paragraph is the only place the README names it: every
  flow the change adds is walked in a browser and recorded once, next to the built diagram.
- **The snapshot caveat.** #8's sentence, kept as `main` wrote it: the sample is abridged, and counts move
  with the tree.
- **The anchor.** `#the-loop-around-the-twelve` would 404: `docs/pipeline.md` renamed its heading to "The loop
  around the thirteen" in #5. Every relative link and anchor in the merged page was resolved against the tree
  and none is missing.

The cut still stands where `main` never wrote: the pipeline output sample, the MCP sequence diagram, and the
second copy of the command list stay out. The page is 353 lines and 18.3 KB against `main`'s 601 and 30.2 KB.

EGM on the resolution, in this context, so not a Goldfish review: the eight hunks were read against
`git diff 1603fb1 origin/main -- README.md` rather than against the conflict markers, which is what caught
the two reverts that were not textual conflicts at all. No Blocker left. Specular is `not run` for the reason
above. Sweep: every row concerns source files this change does not touch, so the answer is `not answered in
this change`.
