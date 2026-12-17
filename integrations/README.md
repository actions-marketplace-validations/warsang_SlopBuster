# Integrations

Artifacts that connect SlopBuster to something other than the command line. None of them are required;
each is a convenience around `slopbuster check`.

| Path | What it is |
| --- | --- |
| `plugin.json` | A plugin manifest for hosts that package skills and commands together. Adjust `${PLUGIN_ROOT}` to your host's convention: some use an environment variable, some a relative path. It is a template, not a universal format. |
| `hooks/pre-commit` | A POSIX shell pre-commit hook that runs the built-in rules only. Fast enough to be invisible. |
| `../skills/slopbuster/SKILL.md` | The skill itself. Copy that directory into whatever location your agent reads. |

## Where each one runs

```mermaid
flowchart LR
  C[git commit] --> H[pre-commit hook: built-in rules only]
  H -->|clean| P[git push]
  H -->|red| S[the commit is refused, in a fraction of a second]
  P --> CI[CI: the full gate, adapters included]
  CI --> N[nightly: --tier deep]
```

## Installing the pre-commit hook

```bash
cp integrations/hooks/pre-commit .git/hooks/pre-commit
chmod +x .git/hooks/pre-commit
```

It looks for `node_modules/.bin/slopbuster`, then `bin/slopbuster.ts` for a checkout of this repository,
then `slopbuster` on `PATH`. If it finds none of them it exits 0 and says so, because a hook that blocks
every commit on a missing tool gets deleted rather than fixed.

## Why the hook uses `--no-adapters`

The built-in rules cover 48 files in a fraction of a second; `tsc`, ESLint and a test suite do not.
A pre-commit hook that takes thirty seconds is a hook people bypass with `--no-verify`, and a bypassed
hook catches nothing. Put the full gate in CI and, if you want it locally, in a pre-push hook:

```bash
exec slopbuster check
```

See [../docs/integration.md](../docs/integration.md) for the per-agent locations and the CI recipes.
