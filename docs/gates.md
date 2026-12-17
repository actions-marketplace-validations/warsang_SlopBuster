# Gates and adapters

SlopBuster runs a list of **gates**. A gate is a function that returns a status, a score from 0 to 1,
and a list of findings. There are two kinds.

- The **native gate** (`slop`) runs the built-in rules. It is always present unless `--no-native`.
- **Adapter gates** wrap a command you already own. They are declared in `slopbuster.config.json`.

## An adapter is a command plus a parser

```json
{
  "id": "eslint",
  "title": "ESLint",
  "detect": ["bin:eslint", "file:eslint.config.*", "file:.eslintrc*"],
  "command": "eslint",
  "args": [".", "--max-warnings", "0", "--format", "json"],
  "parse": "eslint-json",
  "weight": 3,
  "blocking": true,
  "enabled": true,
  "timeoutMs": 900000,
  "minScore": 90
}
```

| Field | Meaning |
| --- | --- |
| `id` | unique gate id, and the name used by `--gates` and `gates.<id>` |
| `detect` | markers that decide whether this tool is in play. `bin:<name>` checks for an executable on `PATH` or in `node_modules/.bin`; `file:<glob>` checks for a file in the tree. Empty means "run if the command exists" |
| `command`, `args` | what to run. `node_modules/.bin/<command>` wins over `PATH`, so a project-local tool beats a global one |
| `parse` | how to read the output: `exit`, `stream`, `eslint-json`, `sarif`, `desloppify` |
| `pattern` | for `stream`: a regex with named groups `file`, and optionally `line`, `column`, `message` |
| `weight` | its share of the score |
| `blocking` | if false, its failures are reported and warn, but do not fail the run |
| `minScore` | its own floor. Use this when the tool scores on a different scale from SlopBuster |
| `timeoutMs` | how long it may run before the gate is a `timedOut` error |

A tool whose `detect` markers are not found is **skipped**, and the report lists it under `Not checked`.
A skipped gate leaves the score denominator. This is deliberate: a missing tool must neither punish a
repository nor be mistaken for a pass.

## Parse modes

| Mode | Expects | Reads |
| --- | --- | --- |
| `exit` | any command | the exit code; non-zero reports the last of stderr as the finding |
| `stream` | line output such as `path:line:col: message` | every line matching `pattern`, defaulting to `file:line[:col] message` |
| `eslint-json` | ESLint's `--format json` | every message, with its rule id and severity. One warning fails, because the preset runs `--max-warnings 0` |
| `sarif` | SARIF 2.1.0 | every result with a location, mapping `error`/`warning`/`note` |
| `desloppify` | `desloppify status --json` | `objective_score`, compared to the adapter's `minScore`, and refuses to trust a score with no completed scan |
| `specular-findings` | Specular's `spec/findings.json`, schema version 2 | each finding, mapping `Critical`/`High` to error and `Medium` to warning. A `workflow_complete` that is not `true` fails: a partial model check has not proven anything |

Anything that is not covered is `stream` with a pattern. That is the whole extension mechanism: no
plugin API, no dependency, no code.

## An adapter can read a file instead of running a command

Some tools leave a report behind rather than printing one. Set `source: artifact` and name the file:

```json
{
  "id": "specular-findings",
  "title": "Specular findings",
  "detect": ["artifact:spec/findings.json"],
  "source": "artifact",
  "artifact": "spec/findings.json",
  "parse": "specular-findings",
  "weight": 2,
  "blocking": true,
  "timeoutMs": 5000
}
```

The adapter is detected by the file existing. When it is absent the gate is *skipped*, not failed, so a
repository that does not use the tool is unaffected. One adapter reads a file or runs a command, never
both; the config rejects the combination.

Artifact adapters are how a tool too heavy to run here still counts: Specular needs Java, TLC,
`tla2tools.jar` and four submodules, so SlopBuster reads its findings instead of executing it. See
[upstreams.md](./upstreams.md).

## Floors on a tool's own scale

`minimumScore` on an adapter is the lowest floor a config may set for it:

```json
{ "id": "desloppify-score", "minScore": 76, "minimumScore": 76 }
```

A config may raise `minScore` above `minimumScore` and may not lower it below; the config is rejected at
load time rather than silently clamped, because a hand-written floor that is quietly raised to something
else is worse than a load error. Use this when a tool measures on a scale where the project-wide floor
does not mean anything.


## Multi-step tools

Some tools need two commands, where the second reads state the first wrote. desloppify is the example:

```json
[
  {
    "id": "desloppify-scan",
    "command": "desloppify",
    "args": ["scan", "--path", ".", "--profile", "ci", "--no-badge"],
    "parse": "exit",
    "weight": 1,
    "blocking": false,
    "detect": ["bin:desloppify"]
  },
  {
    "id": "desloppify-score",
    "command": "desloppify",
    "args": ["status", "--json"],
    "parse": "desloppify",
    "weight": 2,
    "blocking": true,
    "minScore": 76,
    "detect": ["bin:desloppify"]
  }
]
```

Gates run in the order they are declared, so the scan runs first. `minScore` is 76 here and not 90
because desloppify measures on its own scale: the number was measured on this tree, then recorded, which
is the same ratchet applied to a second opinion.

## Presets

A config with no `adapters` key falls back to the presets, so `slopbuster check` in a fresh repository
already runs whatever the project has: ESLint, Biome, `tsc`, `node --test`, Ruff, mypy, `go vet`,
clippy, ShellCheck, Semgrep, gitleaks, actionlint.

`slopbuster init` writes the same list plus the desloppify pair, because a full-repository health
scanner is worth having in CI and not worth having in a pre-commit hook.

### Installing the toolchain

A preset is a declaration plus a detection, not an install. `slopbuster init` writes the list, and `doctor`
reports `marker` for every entry whose binary is missing: the config file exists, the tool does not, so the
gate skips and the report says nothing. `slopbuster setup` closes that gap.

```bash
slopbuster setup                                   # the plan, grouped by ecosystem; exits 0, runs nothing
slopbuster setup --ecosystems node,python          # the same, filtered; still runs nothing
slopbuster setup --ecosystems node,python --yes    # run the argv above, then prove it
```

Three rules decide what it does: it acts only on adapters the config declares and the machine lacks; it
executes only the ecosystems you name, which is how an agent asks you rather than guessing; and `--yes`
names no ecosystem, because an install that guesses is not an install you agreed to.

One more distinction follows from the `file:` versus `bin:` markers. An adapter that detects on a project
file is installed only where that file exists, because a linter with no config in the repository is a
dependency nothing runs; setup reports those as `n/a`. A scanner that detects on its own binary is
installable by definition, since the binary is the thing detection was looking for.

| Ecosystem | How it installs | What it never does |
| --- | --- | --- |
| `node` | `npm install --save-dev` | install a package the project does not gate on |
| `python` | `pipx install`, falling back to `python3 -m pip --user` | run as root, or into the system Python |
| `go` | `go install <module>@latest` | pin a version it cannot verify |
| `rust` | `rustup component add` | assume `cargo` means `clippy`; it probes first |
| `shell` | prints the brew or apt command | execute a package manager it did not detect |

The proof is the last step: after running, setup reads each adapter again and reports `ready`, `installed`
for a tool that is on `PATH` while its adapter still needs a config file, or `missing`. A tool whose installer is absent is `blocked` with that installer's name, and the run exits
3 rather than reporting a green it did not earn.

## How one gate runs

```mermaid
flowchart TD
  P[preset or a config entry] --> D{detect markers}
  D -->|file: marker found| B{command on PATH}
  D -->|bin: marker found| B
  D -->|artifact: file found| ART[read the report it left behind]
  D -->|nothing matched| SKIP[skipped, and listed under Not checked]
  B -->|yes| T{its tier}
  B -->|no| MARK[marker: the config exists, the tool does not]
  MARK --> SETUP[slopbuster setup can install it]
  T -->|fast| RUN[run it: closed stdin, and a timeoutMs]
  T -->|deep| NIGHT[only under --tier deep, in the nightly job]
  ART --> PARSE
  RUN --> PARSE{a parse mode}
  PARSE --> MODES[exit, stream, eslint-json, sarif, desloppify, specular-findings]
  MODES --> F[a finding, or a pass, and never a guess]
  F --> W[weight, blocking, and the adapter's own minimumScore]
  W --> G[gate score: 1.0 on a pass, 0.0 on a failure]
```

### Detect on the project file, not the binary

Prefer a `file:` marker for anything that reads a project. A machine with `go` installed is not a Go
project, and an adapter that fires on the binary alone will happily run `go vet` in a JavaScript
repository. The presets key on `go.mod`, `Cargo.toml`, `tsconfig.json`, `eslint.config.*`,
`biome.json`, `ruff.toml`, `mypy.ini` and `**/*.test.ts` for exactly this reason.

Use `bin:` for standalone scanners that need no project configuration: gitleaks, ShellCheck, Semgrep,
actionlint, desloppify.

Two related guarantees: the child process gets a closed stdin, so a tool that decides to prompt cannot
block the gate, and every adapter has a `timeoutMs`, after which the gate is a `timedOut` error rather
than a hang.

## Adding a tool that is not on the list

1. Find out how it reports problems. If it prints `file:line: message`, you need `stream`.
2. Add an adapter with a `detect` marker so it only runs where it applies.
3. Run `slopbuster check --gates <id>` to see it alone.
4. Decide `blocking`. A formatter or a linter you are still adopting is `blocking: false` until the
   floor is honest; then flip it.

## Gate-level overrides

Any adapter can be retuned without touching the preset:

```json
{
  "gates": {
    "eslint": { "weight": 4, "blocking": true },
    "semgrep": { "enabled": false, "note": "the auto ruleset needs network access this runner does not have" }
  }
}
```

## Invariants

The `invariants` array is the "one canonical owner per fact" mechanism. Give it an owner file, the copies
that must agree, and a regular expression that captures the fact:

```json
{
  "invariants": [
    {
      "id": "node-version",
      "owner": "package.json",
      "copies": ["Dockerfile", "**/*.yml"],
      "pattern": "\"node\":\\s*\"[^\"]+\"",
      "reason": "every runtime must agree on the Node major version"
    }
  ]
}
```

An invariant without a pattern is refused at config load, because an invariant that cannot be checked is
decoration.
