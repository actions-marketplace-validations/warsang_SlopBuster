# Contributing

The short version: this repository runs its own gate on itself, and a pull request that lowers the
score does not merge.

```bash
npm ci
node --test "test/**/*.test.ts"     # 146 tests, about ten seconds
node bin/slopbuster.ts check        # the full gate, adapters included
node bin/slopbuster.ts sweep        # shared values and lane signals, as questions
node bin/slopbuster.ts doctor       # what is installed here and what is not
```

## What a change needs

1. **A test that fails without it.** A rule needs a fixture that triggers it and one that does not.
   `test/rules.test.ts` and `testdata/` are where those live.
2. **The gate green.** `node bin/slopbuster.ts check` must pass. If the change adds a finding you cannot
   fix, that is a conversation in the pull request, not a baseline edit.
3. **A note in the pull request** for anything the gate could not check, with the command you ran and
   what it said.

## Adding a rule

1. Pick the family: comments `SB1xx`, dead weight `SB2xx`, tests and hygiene `SB3xx`, duplication
   `SB4xx`, structure `SB5xx`, hygiene `SB6xx`, invariants `SB7xx`. Ids are never reused.
2. Fill in `summary`, `why` and `fix`. If you cannot write one honest sentence of `why`, the rule is
   taste rather than a mechanical fact and it does not belong here.
3. Choose a class: `zero-tolerance` only for shapes that are always wrong, `budgeted` for shapes that are
   acceptable in numbers, `advisory` for signals that must not dominate the score. See
   [docs/scoring.md](docs/scoring.md).
4. Write two tests: one fixture that triggers it, one that must stay silent. Put deliberately bad code in
   `testdata/`, never in `test/`, because `node --test` executes everything under `test/`.
5. Run `node bin/slopbuster.ts check` and `node bin/slopbuster.ts explain <id>`.

## Adding an adapter

Prefer a config preset over code. An adapter is a command plus a parse mode, so most tools need a JSON
entry in `src/core/adapters.ts` and nothing else. Add a parser only when a tool's output has no usable
shape. See [docs/gates.md](docs/gates.md).

## Releasing

An npm publish and the MCP registry entry are two publications of one version, so `package.json` and
`server.json` move together and a GitHub release is what runs the registry workflow. The sequence, the
files a publish carries and the pre-flight checklist are in [docs/releasing.md](docs/releasing.md).

## Style

- No comments in `src/`. The rationale goes in `docs/`, in a commit message, or in a name. A comment that
  is load-bearing is allowed in a test, where it pins down a fixture.
- Explicit types on exported functions, no `any`, no non-null assertions.
- Errors are typed and carry a hint. A user-facing failure says what to do next.
- Never write to the network in a rule. A gate must run offline.

## The baseline

`slopbuster.baseline.json` is reviewed like code. A pull request that changes it must say why in the
message. `slopbuster baseline --prune` after removing a finding needs no discussion, because it only
lowers numbers.
