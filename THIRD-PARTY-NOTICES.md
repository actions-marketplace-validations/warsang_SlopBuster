# Third-party notices

SlopBuster is MIT licensed — see [`LICENSE`](./LICENSE). This file covers the third-party
work it consumes. Each component below stays governed by its own licence, and that licence
prevails for that component. The vendored files live under [`vendor/`](./vendor/) and are
copied byte-for-byte from pinned commits recorded in [`vendor/upstreams.json`](./vendor/upstreams.json).

Do not redistribute a vendored file under SlopBuster's MIT licence, and do not present it as
our work.

## ponytail

- **Upstream:** https://github.com/dietrichgebert/ponytail
- **Pinned commit:** `5cc61361772831d090f2f4c37129580d3be692ff` (v5.4.0)
- **Licence:** MIT, `Copyright (c) 2026 DietrichGebert`
- **Vendored:** `vendor/ponytail/skills/ponytail-debt/SKILL.md`
- **What we take:** the `shortcut: <ceiling>, <trigger>` marker convention, the legacy
  `ponytail:` prefix, and the `no-trigger` flag for a marker that names no upgrade trigger.
  Rule SB104 implements it over source files.
- **What we do not take:** the debt ledger is prose in upstream with an inconsistent separator,
  so SlopBuster defines its own JSON ledger in `slopbuster.baseline.json` and does not parse
  theirs.

## Specular

- **Upstream:** https://github.com/specular-org/Specular
- **Pinned commit:** `f50bdbb55de6347c697707d2710a2adb7f731d25` (1.6.0)
- **Licence:** Apache License 2.0
- **Vendored:** `vendor/specular/skills/validation-workflow/references/findings-json-format.md`
- **What we take:** the `spec/findings.json` shape (`schema_version` 2), implemented as the
  `specular-findings` parse mode behind an artifact adapter.
- **What we do not take:** we never execute Specular. Its dispatcher needs a repository
  checkout, and its pipeline needs Java, `tla2tools.jar`, TLC, four git submodules, Maven and
  an agent CLI.

## elephant-goldfish-model

- **Upstream:** https://github.com/google/elephant-goldfish-model
- **Pinned commit:** `0ea9ff6db731676878ede3385cf99a2e4fdf0c16` (plugin 0.2.0)
- **Licence:** Apache License 2.0, `Copyright 2026 Google LLC`
- **Vendored:** `vendor/elephant-goldfish-model/skills/egm-review/SKILL.md`,
  `vendor/elephant-goldfish-model/agents/synthesizer.md`
- **What we take:** the review protocol and the report the agent compiles from an independent
  reviewer, used by the design-review half of the workflow.
- **What we do not take:** its CI workflows. They read hard-coded repository and team slugs and
  call the Gemini API, so they cannot run against a local checkout.

## Reference only

The following informed SlopBuster's design and are cited in [`docs/principles.md`](./docs/principles.md).
No code, text or file from them is vendored:

- **PentestSAAS** (private) — the score floor with a recorded baseline, the ledger that must not
  grow, exemptions that require a reason, and the rule that a gate's own policy is tested.
- **desloppify** (third-party CLI) — invoked as an optional adapter; not redistributed.
