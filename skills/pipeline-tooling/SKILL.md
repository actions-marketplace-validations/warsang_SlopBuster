---
name: pipeline-tooling
description: >-
  Wire the language toolchain as adapters so a clean run means every tool actually ran. Use when a
  repository has a linter nobody gates on, when `doctor` reports a tool as a marker without a binary, or
  when `slopbuster pipeline` reports tooling as missing.
license: MIT
---

The most common false green in a repository is a tool that exists in a config and never runs. `doctor`
prints `marker` for exactly that case: the config file is there, the binary is not, so the check skips and
the report says nothing.

This capability is the boring one, and it is the one that catches the largest number of real defects per
minute spent.

## The minimum set

| Language | Linter | Types | Secrets |
| --- | --- | --- | --- |
| TypeScript | `eslint .` | `tsc --noEmit` | `gitleaks detect` |
| Python | `ruff check` | `mypy .` | `gitleaks detect` |
| Go | `go vet ./...` | compiler | `gitleaks detect` |
| Rust | `cargo clippy` | compiler | `gitleaks detect` |
| Shell | `shellcheck` | not applicable | `gitleaks detect` |

SlopBuster ships presets for all of these and runs one only when it detects the tool. Two rules turn a
preset into a gate:

1. **A floor, so a partial pass cannot read as a pass.** `minimumScore: 90` makes the adapter's own score
   binding, and a config floor below it is rejected at load rather than silently clamped.
2. **Blocking, or it is advice.** `blocking: true` is what makes the exit code depend on it.

The presets that ship with 0.1.0 are `eslint`, `tsc`, `node-test`, `desloppify-scan`,
`desloppify-score`, `specular-findings` and `chaos-faults`. `slopbuster doctor` lists the ones this
repository detects, with the path that made it decide. A tool the project uses that is not on that list,
such as `semgrep`, `ruff`, `gitleaks` or a second scanner, is an `adapters` entry of your own: a command,
an argv, and a parse mode, described in [docs/gates.md](../../docs/gates.md#adding-a-tool-that-is-not-on-the-list).

Multi-step tools are the trap. `desloppify` needs a scan before its score exists, so the two presets are
ordered and the second reads the state the first leaves behind. Any tool with the same shape, a scan that
writes a report and a second command that reads it, needs the same treatment, or the score adapter runs
against yesterday's file and reports a green that describes nothing.

```json
{
  "id": "eslint",
  "title": "ESLint",
  "detect": ["file:eslint.config.*", "file:.eslintrc*"],
  "command": "eslint",
  "args": [".", "--max-warnings", "0"],
  "parse": "stream",
  "weight": 3,
  "blocking": true,
  "minimumScore": 95
}
```

## Install it, or it is a marker

`slopbuster init` declares the presets and installs none of them, so a fresh project starts with tools
that report `marker`. Close that before wiring anything:

```bash
slopbuster setup                                   # the plan, grouped by ecosystem; installs nothing
slopbuster setup --ecosystems node,python --yes    # install, then prove it with doctor
```

Ask the user which ecosystems apply — `node`, `python`, `go`, `rust`, `shell` — and pass only those. Setup
installs adapters the config declares and nothing else, never runs `sudo`, never prompts, and finishes by
re-reading each adapter, so "installed" is `doctor` evidence rather than a claim. A tool whose installer
the machine does not have is reported as blocked, with the name of the installer to add.

An adapter that detects on a project file is installed only where that file exists: setup prints `n/a` for
a linter the repository has no config for, because installing it would add a dependency nothing runs. Write
the config first, then install.

The state you are in decides the next command:

```mermaid
flowchart LR
  CFG[the adapter is declared] --> M{marker matched?}
  M -->|no| SKIP[skipped: this project has no such file]
  M -->|yes| B{is the command on PATH?}
  B -->|yes| READY[ready: the gate runs it]
  B -->|no| MARK[marker: the gate would skip]
  MARK --> SETUP[slopbuster setup --ecosystems ... --yes]
  SETUP -->|installs, then re-reads| READY
  SETUP -->|its installer is absent| BLOCKED[blocked, naming the installer]
```

## Prove each tool ran

```bash
slopbuster doctor     # ready, marker, or missing, per adapter
slopbuster check      # every detected adapter, and a Not checked list for the rest
```

A tool reported as `skip` is not a pass. The report lists it under **Not checked**, and that list is the
honest part of any run: it says which questions nobody answered.

## Declare it

```json
{
  "pipeline": {
    "required": ["tooling"],
    "tooling": {
      "evidence": ["eslint.config.js", "tsconfig.json", ".gitleaks.toml"],
      "check": ["node", "bin/slopbuster.ts", "doctor", "--require", "eslint,tsc,gitleaks"]
    }
  }
}
```

`doctor --require` is the proof: it exits non-zero when one of the named adapters is not `ready`, which is
the state a deleted config file produces.

## Done means

- Every adapter the project relies on reports `ready` on a clean machine, not `marker`.
- `slopbuster setup` has run for the ecosystems the user picked, and `doctor` agrees afterwards.
- Every blocking adapter has a floor.
- `slopbuster check` exits non-zero when the linter finds a new issue.

## Boundary

Linters find what their authors thought of. A clean run means the code avoids known bad shapes; it says
nothing about whether the shape is the right one. That is why this capability is second in the order and
not last.
