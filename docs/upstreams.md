# Upstreams

SlopBuster consumes three outside projects instead of reimplementing them. This page says exactly what
is taken from each, and why the rest of each repository is citation rather than machinery.

Verify the pins at any time:

```bash
slopbuster upstream
```

It fails on a hash mismatch, a file the manifest does not list, or a wiring entry that no longer appears
in the code. That last check is what stops vendoring from becoming dead weight.

## Pin, copy, verify

```mermaid
flowchart LR
  UP[a file from the upstream] --> MAN[vendor/upstreams.json: a commit per upstream, a path and sha256 per file, and wiredTo]
  MAN --> COPY[the vendored copy, byte for byte]
  COPY --> VERIFY[slopbuster upstream]
  MAN --> VERIFY
  VERIFY -->|a sha256 differs| RED[fails]
  VERIFY -->|a file the manifest omits| RED
  VERIFY -->|a wiredTo file or mustContain string is gone| RED
  VERIFY -->|everything agrees| GREEN[passes]
```

The third refusal is the one that keeps vendoring honest: an upstream nobody references any more is dead
weight, and the check says so before a reader does.

## The three, and what each is for

| Upstream | Licence | Consumed as | The thing we take |
|---|---|---|---|
| [ponytail](https://github.com/dietrichgebert/ponytail) | MIT | its on-disk convention | `shortcut: <ceiling>, <trigger>`, the legacy `ponytail:` prefix, and the `no-trigger` flag — SB104 |
| [Specular](https://github.com/specular-org/Specular) | Apache-2.0 | its artifact format | `spec/findings.json`, read by the `specular-findings` parse mode |
| [elephant-goldfish-model](https://github.com/google/elephant-goldfish-model) | Apache-2.0 | an agent reads it | the review protocol and the report shape, for reviewing a plan |

### ponytail

A deliberate shortcut is marked in a comment, naming the limit it accepts and the condition that should
make someone come back:

```ts
// shortcut: linear scan over every row, add an index past ten thousand rows
```

SB104 fails a marker that names no ceiling, and fails one that names no trigger — upstream calls that
`no-trigger` and counts it as the debt that rots. Both `,` and `;` separate the two halves, because
upstream's own markers use both.

SlopBuster does not parse ponytail's debt ledger. Upstream writes it as prose with an inconsistent
separator, so the ledger here is JSON, in `slopbuster.baseline.json`, and the marker convention is the
part that crosses over.

### Specular

Specular finds bugs in system code with TLA+ model checking. It is not runnable from here and is not
meant to be: its own docs say the dispatcher needs a repository checkout rather than an installed wheel,
and the pipeline needs Java, `tla2tools.jar`, TLC, four git submodules, Maven and an agent CLI.

What is portable is the artifact it leaves behind:

```json
{
  "schema_version": "2",
  "workflow_complete": true,
  "findings": [
    {
      "id": "MC-1",
      "title": "the queue drains twice on retry",
      "severity": "High",
      "invariant": "NoDoubleDrain",
      "affected_code": ["src/queue.ts:812"]
    }
  ]
}
```

The `specular-findings` adapter reads that file when it exists and skips when it does not. Severity
mapping: `Critical` and `High` are errors, `Medium` is a warning, anything else is informational. A
`workflow_complete` that is not `true` fails the gate rather than scoring a partial run — an unfinished
model check has not told you the system is clean.

### elephant-goldfish-model

This one audits design documents, not source files. It has no package entry point at all: no `[project]`
table, no root `package.json`, and distribution only through agent-plugin manifests. So there is nothing
to invoke, and a parser for its prose severities would be a bad idea.

What it does have is a review protocol and a report shape, both self-contained markdown. Those are
vendored and used by the agent for the half of the problem a rule engine cannot reach: a correct file
that implements the wrong plan. The protocol's own boundary is kept — a review in the same context as
the work is not an independent review, and the skill says so rather than pretending.

## Why not depend on them instead

- **ponytail** is on npm as `@dietrichgebert/ponytail`, but its `exports` point at an agent-plugin
  module and it has no `bin`. Nothing to invoke; the reusable part is a fifteen-line convention.
- **Specular** has a real `[project]` table and console script, but is checkout-only in practice and
  carries a JVM-scale dependency tree.
- **elephant-goldfish-model** is not packaged at all.

A dependency would add install weight to reuse a format. Vendoring the format with a pinned commit and a
hash is smaller, checkable, and honest about what came from where.

## Adding one

1. Copy the file into `vendor/<id>/`, keeping its upstream-relative path.
2. Record repo, full commit sha, version, licence, what you take, and `sha256` in
   [`vendor/upstreams.json`](../vendor/upstreams.json).
3. Add a `wiredTo` entry naming the file and a string it must contain. `test/upstreams.test.ts` and
   `slopbuster upstream` both fail if that reference disappears.
4. Keep upstream licence headers. If a file has none, the provenance is
   [`THIRD-PARTY-NOTICES.md`](../THIRD-PARTY-NOTICES.md) and the manifest.

Never edit a vendored file in place. Re-vendor it and update the hash in the same commit, so the diff
shows that upstream text changed.
