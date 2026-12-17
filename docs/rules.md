# Rules

`slopbuster rules` is authoritative: it reads the registry at run time, so it can never be out of date
with the code. `slopbuster explain SB301` prints the rationale, the fix, and the options for one rule.

This page is the map, not the source of truth. Ids are `SB` plus three digits; the first digit is the
family.

Every rule carries a fixture pair in [`testdata/rule-fixtures.json`](../testdata/rule-fixtures.json): code
it must catch, and similar code it must leave alone. `test/rule-coverage.test.ts` fails when a rule has
no pair, when the positive stops firing, or when the negative starts. A rule that silently matches
nothing passes every other check in this repository, which is why this one exists.

## What a rule is made of, and how it stays honest

A rule is data plus a check, and the fixture pair is the part that stops it rotting silently.

```mermaid
flowchart LR
  R[rule: id, class, weight, severity] --> W[summary · why · fix]
  R --> CHK[check: reads the masked scan]
  CHK --> POS[a fixture that must fire]
  CHK --> NEG[a fixture that must stay silent]
  POS --> COV[test/rule-coverage.test.ts]
  NEG --> COV
  COV -->|either half breaks| RED[the suite fails]
  R --> CLI[slopbuster rules · slopbuster explain]
```

A rule with no fixture pair passes every other check in this repository while matching nothing, which is
the failure this loop exists to catch.

## Comments (SB1xx)

| Id | Class | What it catches |
| --- | --- | --- |
| SB101 | zero-tolerance | a comment standing in for code: `... existing code ...`, `your code here`, `implementation omitted`, a bare `...` |
| SB102 | budgeted | a comment narrating the edit: "now we validate", "added the retry", "step 1" |
| SB103 | advisory | a decorative banner of `=====` or `****` |
| SB104 | budgeted | a `TODO`/`FIXME`/`HACK` with no owner and no trigger, or a `shortcut:`/`ponytail:` marker that names no ceiling and no upgrade trigger. The marker convention comes from ponytail; the `no-trigger` case is theirs too |
| SB105 | zero-tolerance | an emoji in a source comment |
| SB106 | zero-tolerance | transcript text in source: "as an AI", "here is the updated file", an AI co-author trailer |

Markdown is never scanned by these: documentation is allowed to discuss the thing it documents.

A `shortcut:` marker accepts `,` or `;` between its ceiling and its trigger, because ponytail's own
markers use both. The full convention is at
[`vendor/ponytail/skills/ponytail-debt/SKILL.md`](../vendor/ponytail/skills/ponytail-debt/SKILL.md).

## Dead weight (SB2xx)

| Id | Class | What it catches |
| --- | --- | --- |
| SB201 | zero-tolerance | an empty `catch`, `.catch(() => {})`, `.catch(console.error)`, an `except:` block that only passes |
| SB202 | advisory | a function or arrow whose whole body forwards the same arguments to another function |
| SB203 | budgeted | a dependency declared in the manifest and imported nowhere |

SB202 only fires when the arguments are *identical*, which keeps precision high. A wrapper that adds a
default, narrows a type or renames a concept is doing work and is not reported.

## Hygiene (SB3xx, SB6xx)

| Id | Class | What it catches |
| --- | --- | --- |
| SB301 | zero-tolerance | any inline suppression: `eslint-disable`, `@ts-ignore`, `@ts-nocheck`, `# type: ignore`, `# noqa`, `biome-ignore`, `prettier-ignore`, `istanbul ignore`, `NOLINT`, `# nosec`, `@SuppressWarnings`, `allow(dead_code)` |
| SB601 | zero-tolerance | an editor artifact or scratch file: `.orig`, `.rej`, `.bak`, `Untitled 2.ts`, `x copy.py`, `.DS_Store`, a committed `.env` or private key |
| SB602 | budgeted | trailing whitespace, no final newline, mixed line endings, mixed tabs and spaces |
| SB603 | zero-tolerance | a literal shaped like a live credential: an AWS key id, a private key block, a GitHub, Slack, Google, npm, SendGrid or Stripe key, a JWT |
| SB604 | budgeted | a key, password or token assigned a string literal that is not an obvious placeholder |

SB603 and SB604 are a second line behind a real secret scanner, not a replacement. gitleaks is included
as an adapter for a reason.

## Tests (SB3xx)

| Id | Class | What it catches |
| --- | --- | --- |
| SB302 | zero-tolerance | `.only`, `.skip`, `.todo`, `xit`, `xdescribe`, `@pytest.mark.skip`, `#[ignore]`, `t.Skip` |
| SB303 | budgeted | a test case whose body asserts nothing |
| SB304 | zero-tolerance | `expect(x).toBe(x)`, `expect(true).toBe(true)`, `assert True` |
| SB305 | zero-tolerance | a scope with source files and no meaningful test coverage of them |

`.only` is a zero-tolerance error because it silently disables the rest of the suite: the build goes
green while coverage drops, and nothing says so.

## Duplication (SB4xx)

| Id | Class | What it catches |
| --- | --- | --- |
| SB401 | budgeted | a run of six or more identical normalised lines in two places (files under `fixtures/`, `__snapshots__/`, `testdata/` and `golden/` are skipped) |
| SB402 | advisory | one string literal of eight or more characters, appearing three times across two or more files, outside an import |

## Structure (SB5xx)

| Id | Class | What it catches |
| --- | --- | --- |
| SB501 | advisory | a source file over 600 lines |
| SB502 | advisory | a function body over 80 lines |
| SB503 | advisory | control flow nested more than eight indentation levels deep |

SB503 requires the nesting to pass through at least two control-flow branches, so a deeply nested object
literal is not reported as deep control flow. That distinction is the difference between a rule people
keep and a rule people turn off.

## Invariants (SB7xx)

| Id | Class | What it catches |
| --- | --- | --- |
| SB701 | zero-tolerance | a copy that disagrees with the declared owner of a fact |

Configured per repository:

```json
{
  "invariants": [
    {
      "id": "default-branch",
      "owner": "src/config.ts",
      "copies": ["**/*.ts"],
      "pattern": "DEFAULT_BRANCH\\s*=\\s*'[^']+'",
      "reason": "the branch name must have one owner"
    }
  ]
}
```

The owner's first match is canonical; every copy in a matching file must match it exactly. An invariant
with no `pattern`, or with a pattern that is not a valid regular expression, is a config error rather
than a silently skipped check.

## Options

Every rule that has knobs declares them, and `slopbuster explain <id>` prints them with their defaults.
Set them per repository:

```json
{
  "rules": {
    "SB501": { "enabled": false },
    "SB502": { "severity": "warning", "options": { "maxLines": 120 } },
    "SB401": { "options": { "minLines": 10, "minChars": 120 } },
    "SB305": { "options": { "minSourceFiles": 5, "minTestRatio": 0.2 } }
  }
}
```

A rule can be turned off. That is a legitimate choice for a repository whose domain makes it wrong, and
it is visible in one place instead of being defeated file by file with suppression comments.

## What is not checked

The tool is a text and structure analyser, not a compiler front end. Being explicit about that is the
point of the `Not checked` section in every report; these are the standing gaps.

- **Semantic bugs.** A rule cannot tell whether `total / count` should have been `total / (count - 1)`.
  That is what tests and [Specular](https://github.com/specular-org/Specular)-style modelling are for.
- **Unused exports and dead code inside a file.** SB203 reads the manifest, not the module graph, so an
  exported function nobody imports is invisible. A bundler or a type-aware linter sees it; this does not.
- **Copy-paste that was renamed.** SB401 matches identical normalised lines, so a duplicated block with
  every identifier renamed is not caught.
- **Type-level slop.** `any`, unsound casts and impossible states are `tsc` and ESLint territory, which
  is why both ship as adapters rather than being reimplemented here.
- **Intent.** "This abstraction is premature" is a judgement. SB202 can prove a wrapper forwards its
  arguments and does nothing else; it cannot prove the abstraction is wrong in principle.
- **A language with no dialect.** Comments, strings and regex literals are parsed for TypeScript,
  JavaScript, Python, Go, Rust and shell, plus any extension declared under `dialects`. An undeclared
  extension is walked, so SB601 still sees the file, but the comment and code-shape rules stay out of the
  way rather than guess — and a tree with nothing readable fails instead of scoring 100. See
  [languages.md](languages.md).
- **Semantic precedence of a regex literal.** TypeScript's `/` is division or a regex depending on
  context. The lexer uses the standard previous-token heuristic, which is right for ordinary code and can
  be wrong for deliberately obfuscated code.
