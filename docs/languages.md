# Languages

## The short answer

The built-in rules read six languages out of the box. Any other language is either declared under
`dialects`, or it is not scanned — and a repository that cannot be scanned fails instead of scoring 100.

Adapters are not language-bound at all: they are commands plus a parse mode, so the language's own
linter is the honest way to cover a language the built-in rules do not read. See
[gates.md](gates.md).

## How a file is read

```mermaid
flowchart LR
  F[a file] --> EXT{its extension}
  EXT -->|built in| LANG[language: ts, js, py, go, rs, sh, md, json]
  EXT -->|declared under dialects| DIA[dialect: c-like, python, hash]
  EXT -->|neither| NOSCAN[not scanned, and listed as such]
  LANG --> LEX[the lexer masks comments and strings]
  DIA --> LEX
  LEX --> SCAN[one masked view: comments, strings, imports, lines]
  SCAN --> BUILT[24 built-in rules]
  BUILT --> LIMIT[SB502 and SB203 stay ts and js only: they match call shapes]
```

A dialect buys masking, not meaning. There is no type information and no parser, so a rule that needs a
call shape skips a language it was not written for rather than guessing.

## Read out of the box

| Extension | Dialect | What is masked | Notes |
| --- | --- | --- | --- |
| `.ts` `.mts` `.cts` `.tsx` `.js` `.mjs` `.cjs` `.jsx` | `c-like` | `//`, `/* */`, strings, template literals, regex literals | the reference target: every rule applies, including SB502 and SB203 |
| `.go` `.rs` | `c-like` | `//`, `/* */`, strings | no regex-literal detection |
| `.py` `.pyi` | `python` | `#`, strings, triple-quoted docstrings | |
| `.sh` `.bash` `.zsh` | `hash` | `#` at the start of a word, strings | `$#` is not read as a comment |
| `.md` `.mdx` | `prose` | nothing | read for documentation only |
| `.json` `.jsonc` | `none` | nothing | read for configuration checks |

## Declaring another language

Three comment syntaxes cover most of the rest:

```json
{
  "dialects": {
    ".java": "c-like",
    ".kt": "c-like",
    ".rb": "hash",
    ".lua": "hash"
  }
}
```

`c-like` reads `//` and `/* */`. `hash` reads `#`. `python` reads `#` and triple-quoted strings.

Declaring an extension does two things: it brings `**/*<ext>` into `sources`, and it gives those files a
lexer. A declared file is masked exactly like the built-in language that shares its dialect, so comment
rules (SB101–SB106), duplication (SB401–SB402), whitespace and stray files (SB601–SB602), literal
credentials (SB603) and hardcoded secrets (SB604) all apply to it.

What a dialect cannot give you is language *meaning*. There is no type information and no parser, only a
masked text view, so:

- **SB502 (oversized function) and SB203 (pass-through wrapper) stay `ts`/`js` only.** They match call
  shapes from those languages; running them on Java or Kotlin would produce noise, so they skip the file.
- **SB201 (empty `catch`) matches `catch (...) {` shapes.** That fires on Java, C#, Kotlin, Swift and PHP,
  and not on Ruby or Python, which use differently spelled handlers.
- **SB303–SB305 (tests) are written against JS and Python idioms.** A declared language is scanned for
  slop, not for test quality.
- **Java and Kotlin `"""` text blocks are not recognised** as strings, so a `//` inside one could be read
  as a comment. Rare enough to accept; the finding is a place to look, not a verdict.

If you need what those rules would need, run the language's own tool as an adapter: `spotbugs`,
`checkstyle`, `detekt`, `rubocop`, `phpstan` and `swiftlint` all emit SARIF.

## What happens when nothing is readable

A repository where no in-scope file has a dialect is a blind spot: the rules would find nothing and the
score would be 100. That is a failed gate, not a pass.

```
slop               ERROR  0.000  5.0    0 findings, 0 errors

Verdict  FAIL
  gate slop did not complete: no source file the built-in rules can read: 1 file(s) in .java belong
  to a language they do not parse, so this gate would pass on an empty scan. Declare those extensions
  under "dialects", or rely on adapters for this repository.
```

The exit code is 1. The gate is `error`, not `fail`, because the gate could not do its job at all.

Partial coverage is allowed — most repositories have a vendored or generated corner — but it is never
silent. The unscanned files are listed under **Not checked**:

```
Not checked
  built-in rules skipped 12 file(s) in .java; declare those extensions under "dialects" to scan them
```

Machine formats carry the same facts as gate metrics: `scannableFiles`, `unscannedCodeFiles` and
`unscannedExtensions`.

## The three ways out

1. **Declare the dialect.** Correct when the language uses one of the three comment syntaxes and you want
   the shape rules to apply.
2. **Ignore the tree.** `"ignore": ["legacy/"]` excludes it from the walk entirely. Correct for vendored,
   generated or third-party code that nobody can fix.
3. **Run adapters only.** Set `"enabled": false` on the `slop` gate, and the score comes from the tools you
   wired. Correct when the language has a real linter and you would rather trust it than a text scan.

Whatever you choose, write it down: the choice is a statement about what this repository does and does not
check, and the next person reads it from the config rather than from the diff.
