# Vendored upstreams

These files are third-party work, copied byte-for-byte from the commit recorded in
[`upstreams.json`](./upstreams.json). They are not ours, they are not edited here, and
their own licences govern them — see [`THIRD-PARTY-NOTICES.md`](../THIRD-PARTY-NOTICES.md).

Three repos are worth consuming, and for three different reasons. The rest of what they
contain is citation, not machinery.

| Upstream | How we consume it | What that means concretely |
|---|---|---|
| [ponytail](https://github.com/dietrichgebert/ponytail) (MIT) | its on-disk convention | Rule SB104 accepts `shortcut: <ceiling>, <trigger>` and the legacy `ponytail:` prefix, and applies its `no-trigger` rot flag. |
| [Specular](https://github.com/specular-org/Specular) (Apache-2.0) | its artifact format | Parse mode `specular-findings` reads `spec/findings.json`. Specular itself needs Java, TLC, four submodules and an agent CLI, so we never run it. |
| [elephant-goldfish-model](https://github.com/google/elephant-goldfish-model) (Apache-2.0) | an agent reads it | The design-review protocol and report shape, for the half of the workflow that reviews a plan rather than a file. |

## Why not depend on them instead

- **ponytail** publishes to npm as `@dietrichgebert/ponytail`, but its `exports` point at an
  agent-plugin module and it has no `bin`. There is nothing to invoke; the reusable part is a
  one-line marker convention, so depending on it would add a dependency to reuse fifteen lines.
- **Specular** has a real `[project]` table and console script, but its own docs say the
  dispatcher needs a checkout and "not from a plain wheel install", and `tla2tools.jar` is not
  in the tree. It cannot be a portable dependency of a code-quality gate.
- **elephant-goldfish-model** has no `[project]` table and no root `package.json` at all. It is
  distributed only as agent-plugin manifests.

So the composition is: take the format each repo actually defines, and say plainly which file it
came from.

## Adding or updating one

1. Copy the file in, keeping its upstream-relative path under `vendor/<id>/`.
2. Record the commit, the licence and a `sha256` in `upstreams.json`.
3. Point `wiredTo` at the code that uses it. `test/upstreams.test.ts` fails if nothing references
   it, so vendoring cannot create dead weight.
4. Run `slopbuster upstream` — it fails on a hash mismatch, a missing file, or an unlisted file
   under a vendored directory.

Updated files keep their upstream licence headers. If an upstream file has none (ponytail's
skills do not), the provenance lives in `upstreams.json` and `THIRD-PARTY-NOTICES.md`.
