# A composite GitHub Action, so the gate installs by reference

## Why

Every integration path in `docs/integration.md` asks a user to install the package first: `npx slopbuster`
inside a workflow, or `npm i -D slopbuster` plus a `run:` step. Both are correct and both need the user to
author a workflow that gets the ordering right — checkout, Node, install, run, upload. The Marketplace and
the `uses:` form are the distribution channel that skips that authoring, and the repository has no
`action.yml`, so `uses: warsang/SlopBuster@<ref>` does not resolve today.

One file closes that: a composite action that runs the engine from its own checkout against the
workspace, so a consumer needs no install step and no version of their own.

## EGM pass

**Not an independent review.** No subagent dispatch exists in this session, so the five phases ran in the
same context as the design work. Per `vendor/elephant-goldfish-model/skills/egm-review/SKILL.md` and
`AGENTS.md`, that is `not run` as a Goldfish review, and it is recorded here rather than presented as one.

- **Blocker, a release would publish a registry entry that cannot install.** `registry.yml` fires on
  `release: published` and publishes `server.json`'s `0.2.0`, while npm's `latest` is `0.1.2`: 0.2.0 was
  never published, because the repository holds no `NPM_TOKEN`. `docs/releasing.md` names that state as
  the broken one ("a registry entry pointing at an unpublished version is a broken install"). A Marketplace
  listing needs a release, so this change ships the action and stops short of the release. Order is
  `npm publish` by the maintainer, then the tag and release, then the Marketplace checkbox.
- **Major, two versions of one engine.** The action runs its own checkout; a repository that pins
  `slopbuster@0.1.2` in `devDependencies` and calls `@v0.2.0` scores with a different engine in CI than it
  does locally. Not fixable inside the action; the doc says to pin the action ref to the same release.
- **Major, the Node floor is 22.18 and the failure is cryptic.** TypeScript runs directly, so an older
  interpreter fails in the loader with a message that names neither the action nor the floor. A version
  guard that states both is cheaper than the support thread.
- **Major, a smoke job that only proves the happy path.** `AGENTS.md` asks for the negative case: put one
  instance back and watch the check go red. The smoke workflow asserts a clean tree passes **and** that an
  SB101 tree makes the action exit non-zero.
- **Nit, input interpolation.** `${{ inputs.args }}` inside a `run:` is command substitution waiting for a
  quote. Every input travels through `env` and is referenced as a shell variable.

## Ponytail pass

- **Cut**: `outputs` (score, report path). `--format json > file` in the next step is the same thing with
  no YAML to maintain. Ceiling: a consumer cannot read the score without parsing. Upgrade: when someone
  asks for it with a reason a following step cannot serve.
- **Cut**: SARIF upload and pull-request commenting inside the action. Both need permissions and an event
  shape the action does not own, and `docs/integration.md` already shows them as two steps.
- **Cut**: an `install: npm` mode selecting between the checkout and `npx`. One path, versioned by ref.
- **Cut**: a Node matrix. The floor is one number.
- **Cut**: folding the smoke workflow into `ci.yml`. Separate file, separate name, and the existing
  `requiredChecks` list stays untouched: what may merge is a maintainer decision, not a side effect of
  this change.

## Diagram

Drawn before the code. Validated by the user's instruction of 2026-12-17, "do all the ones you can by
yourself", which is the answer to the two items named in the preceding turn: the Action wrapper, and the
MCP registry publish. The second became a Blocker above rather than an action, and is reported instead of
performed.

```mermaid
flowchart TD
  subgraph consumer[a consuming repository]
    W[.github/workflows/whatever.yml] --> U["uses: warsang/SlopBuster@v0.2.0"]
  end

  subgraph action["action.yml at the SlopBuster root"]
    U --> S1[setup-node :: node-version input, default 22.18]
    S1 --> S2[guard: Node >= 22.18, or fail naming the floor]
    S2 --> S3["cd GITHUB_WORKSPACE"]
    S3 --> S4["node GITHUB_ACTION_PATH/bin/slopbuster.ts check<br/>--format input --no-color, args input, path input"]
  end

  S4 -->|exit 0| G[green check]
  S4 -->|exit 1| R[red check: the ratchet held]
  S4 -->|exit 2 or 3| C[red check: it could not run]

  subgraph smoke[.github/workflows/action-smoke.yml]
    P1[clean tree, --no-adapters] --> E1[expect pass]
    P2[an SB101 fixture under .action-smoke/] --> E2[expect failure]
  end

  subgraph release[the release it waits on]
    N[npm publish 0.2.0 by maintainer] --> T[tag v0.2.0 and a release]
    T --> M[Marketplace publish is a web checkbox]
    T --> RG[registry.yml over OIDC]
  end
```

## Boundary

Out of scope, and why: the npm publish (no `NPM_TOKEN` in this repository), the tag and release (they
would trigger `registry.yml` before npm carries 0.2.0), the Marketplace checkbox (web UI only), and every
listing outside GitHub (no credentials, and a maintainer should be the voice in a community).

## Closing

### The shape that shipped

```mermaid
flowchart TD
  subgraph consumer[a consuming workflow]
    U["uses: warsang/SlopBuster@node-ref"]
  end

  subgraph act[action.yml]
    U --> S1[setup-node, pinned by sha]
    S1 --> S2{Node 22.18 or newer?}
    S2 -->|no| X[fail, naming the floor]
    S2 -->|yes| S3[check --format input --quiet<br/>args input, path input]
  end

  S3 --> E{exit code}
  E -->|0| P[green]
  E -->|1| F[red: the ratchet held]
  E -->|2 or 3| C[red: it could not run]

  subgraph smoke[action-smoke.yml, asserts both directions]
    T1[a clean tree] -->|expect 0| P
    T2[an SB101 fixture] -->|expect non zero| F
  end

  subgraph closed[still closed, and why]
    N["npm publish 0.2.0<br/>no token here"] --> TG[tag and release]
    TG --> MK[Marketplace checkbox, web only]
    TG --> RG["registry.yml, safe only<br/>once npm carries 0.2.0"]
  end

  U -.->|waits on| TG
```

The loop after the code, in the order `AGENTS.md` names. **Specular: not run.** It needs Java and TLC, and
`slopbuster.config.json` records that the findings adapter reads `spec/findings.json` rather than executing
the hunter, so there is no run to report as clean.

**EGM pass on what was built.** Same context again, so the same caveat as above: not an independent
review.

- **Major, fixed: the shell was bash 4 only.** `read -r -a extra` plus `"${extra[@]}"` under `set -u`
  fails on the bash 3.2 that macOS runners still carry, and it fails on the *default* input, where `args`
  is empty. Replaced with one unquoted expansion guarded by `set -f`, so the words split as intended and a
  glob in an argument cannot expand.
- **Major, fixed: `--format json` was not JSON.** The engine writes a progress line to stdout, so
  `check --format json > report.json` produced a file that no consumer can parse. The action passes
  `--quiet`, which the engine pairs with `json` internally for the `score` command and which leaves the
  text and markdown reports whole. Verified for all four formats.
- **Nit, accepted: no `outputs`.** A consumer that wants the score parses `--format json` in a following
  step. The ceiling and the trigger are in the ponytail pass above.
- **Nit, accepted: the smoke job runs `--no-adapters`.** It proves the plumbing and the ratchet, not the
  adapter path; `ci.yml`'s `slop gate` job already runs that with `npm ci`.
- **Blocker, unresolved and recorded rather than looped.** The action cannot be advertised at a tag until
  `npm publish 0.2.0` happens, because `registry.yml` publishes `server.json` on `release: published` and
  npm's `latest` is `0.1.2`. Publishing now would create the exact broken install `docs/releasing.md`
  names. The order is a maintainer's: `npm publish`, then the tag, then the Marketplace checkbox.

**What ran**

| Check | Result |
| --- | --- |
| `node --test "test/**/*.test.ts"` | 320 pass, 0 fail |
| `eslint . --max-warnings 0` | clean |
| `tsc --noEmit` | clean |
| `node bin/slopbuster.ts check` | PASS, 100.0 / 100, baseline 100.0 |
| `node bin/slopbuster.ts sweep` | 52 files, 155 candidates, none introduced here |
| `node bin/slopbuster.ts pipeline` | tooling proven, 0 problems among the required |
| `node bin/slopbuster.ts assurance` | 3 evidence, 2 waived, 1 debt, 0 missing |

The action's own `run:` block was extracted from `action.yml` and executed against scratch trees: clean
tree passes, an SB101 tree fails, `text`, `json`, `sarif` and `markdown` all render, and the Node guard
rejects `20.11.0` and `22.17.0` while accepting `22.24.0`.

**Not checked.** The two workflows do not execute here: there is no Actions runner in this sandbox, so the
`uses: ./` path, the `setup-node` step and the `steps.gate.outcome` assertion are reasoned from the YAML
and verified only through the shell they invoke. The bash 3.2 claim is reasoned, not observed: the only
interpreter available is bash 5.2, and the fix is written to avoid the construct rather than to prove the
old one breaks.
