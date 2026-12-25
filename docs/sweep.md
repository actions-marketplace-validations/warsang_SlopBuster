# The sweep

`slopbuster check` scores the code in front of it. `slopbuster pipeline` says whether a capability is
declared and proven. Neither reads the *corpus*: which words the tree shares, and which risks it carries.
That is the gap the ontology lane keeps falling into, and the reason a lane waived last year is never
re-read.

```bash
slopbuster sweep
```

The sweep reads every in-scope source file and answers two questions about the whole tree. It never fails a
run: its rows are questions, not findings, and the exit code is 0 whatever the tree looks like. Nothing it
reports can be waived, suppressed or baselined, because nothing it reports is a claim.

## The two halves

### Ontology candidates

A value written in two different files, with no invariant owning it. And a name that carries a unit or a
closed set — `amount`, `expiresAt`, `status`, `timeoutMs` — used in two different files.

Those are the two shapes from which "the frontend and the backend disagree about a field" is built. One
literal repeated in two files is a fact with no owner. One unit-bearing name in two files is a fact whose
unit nobody wrote down.

An import is not a use. `import { amount } from './money'`, `from app.money import amount` and
`use crate::money::amount;` do not make the importer a second site, because the question is where the word
is *written*, not where it travels: a name that is defined once and imported everywhere is already unified,
and reporting it would train you to ignore the list. One shape still slips through, and it is the one the
line rule cannot see: a parenthesised import list spread over several lines, where the entries sit on lines
of their own.

```text
literals  a value written in two files with no invariant owning it
  'warning'          12 file(s)  src/core/baseline.ts:14, src/core/config.ts:87
  'fail'              8 file(s)  src/cli/commands.ts:105, src/core/score.ts:51
  'zero-tolerance'    7 file(s)  src/core/score.ts:21, src/core/types.ts:23

names  a word that carries a unit or a closed set, used in two files
  weight            18 file(s)  src/cli/commands.ts:208, src/cli/scaffold.ts:11
  minScore          14 file(s)  src/cli/commands.ts:53, src/cli/parse.ts:81
  timeoutMs          9 file(s)  src/cli/commands.ts:406, src/cli/scaffold.ts:23
```

This sample is copied from a real run of this repository, abridged to three rows per list. It is a
snapshot, not a fixture: the counts and the line numbers move as the tree moves, so they will not match
your checkout, and re-running the command in your tree is the only way to see yours. Read what it found
here: `'zero-tolerance'`, `weight`, `minScore`, `timeoutMs` — the vocabulary of this tool itself, which had
never been written down once. That is the ordinary result, not a bad one, and it is why the command exists.

Each row carries evidence for two of the files it found, in path order, and `--format json` carries every
one of them.
The answer to a row is one of three, and all three are answers:

- **A concept.** It gets a unit, an owner, and a mechanism (a brand, a lint rule, an invariant). The
  ontology runbook carries the method.
- **An invariant.** The value exists once in an owner file and its copies are checked against it. An
  invariant also silences the row for the values it owns, so a probed corpus stays quiet.
- **Not a concept.** A protocol word means the same thing everywhere and owes nobody a rule. Say so.

### Lane signals

The seven risk lanes, each paired with its state in `slopbuster.config.json` and the signals the tree
actually contains:

| Lane | What it counts |
| --- | --- |
| `dst` | clock reads, timers and entropy: `Date.now`, `new Date`, `performance.now`, `Math.random`, `setTimeout`, `setInterval`, `hrtime` |
| `fuzz` | parse boundaries: `JSON.parse`, `new RegExp`, `split`, and files named for a parser, lexer, codec or serializer |
| `mutation` | branches and boolean operators, which is the surface a wrong line hides in |
| `properties` | closed-set dispatch — `switch`, `Record<`, `.includes(`, `Object.keys(` — which is where a law can be quantified and where a case is easy to forget |
| `model` | durable writes, renames, transactions, locks, retries and queues |
| `chaos` | subprocesses, servers, fetches and environment reads |
| `inventory` | registries, `as const` maps, `Record` types and enums |

A satisfied lane with signals is the ordinary case. **A waived or debt lane with signals is the row worth
reading**, because it is the one place the tool can show you that the sentence in your config may have
stopped being true:

```text
lanes  the signal each risk lane can see in the tree
  mutation   debt       46 file(s)  src/cli/commands.ts:44, src/cli/main.ts:41
      46 file(s) carry this signal, which is the work the debt names: check the debt sentence still
      describes it.
  fuzz       evidence   23 file(s)  src/cli/commands.ts:442, src/cli/parse.ts:1
  properties evidence   22 file(s)  src/cli/commands.ts:130, src/cli/parse.ts:106
  model      evidence    2 file(s)  src/cli/commands.ts:90, src/core/machine.ts:51
  dst        waived      2 file(s)  src/core/engine.ts:198, src/core/exec.ts:73
      2 file(s) still carry this signal, so re-read the waiver against them: if the risk applies,
      the waiver owes evidence or debt instead.
  chaos      evidence    1 file(s)  src/core/exec.ts:12
  inventory  evidence   18 file(s)  src/core/assurance.ts:23, src/core/baseline.ts:41
```

Also from the same run, untruncated this time because every lane carries a signal worth reading. Same
caveat: the tree has moved since, and the numbers with it.

Signals are not evidence of a bug. `setTimeout` in a file that formats a log line does not mean the
scheduler needs a simulation. They are a prompt to re-read a claim about the code, and the claim is
still yours to write.

## The two moments it runs

```mermaid
flowchart LR
  subgraph setup[once, at set-up]
    H1[adopt] --> H2[slopbuster sweep] --> H3["one question per concept<br/>that needs domain knowledge"] --> H4[ontology, invariants and lanes declared]
  end
  subgraph change[every risky change]
    C1[the code] --> C2[slopbuster sweep] --> C3["new concept? new owner?<br/>unified value for the gap?"] --> C4[the rule lands with the change] --> C5[pipeline · check · EGM · Specular]
  end
  H4 --> C1
```

**At set-up**, it is the step before the ontology file exists: an agent that names concepts from memory
writes a glossary for the file it happened to open. The sweep makes the corpus the input, and the questions
that survive it are the ones worth asking the user.

**On a change**, it is the step after the code and before `slopbuster pipeline`. A value introduced in a
change usually already exists somewhere else, and the sweep is how the change finds out. Rows the change
does not touch are `not answered in this change`, which is a fine answer as long as it is written down.

## What it cannot do

- **It cannot decide the concepts.** It counts names; it does not know that `amount` is cents. That is why
  the runbooks make the user answer, one question at a time.
- **It cannot see a unit that lives only in prose.** A markdown table describing the currency is invisible
  to a lexer that reads code.
- **It cannot see a magic number.** Bare numeric literals are not candidates: a unit inferred from `5000`
  is a guess dressed as a finding. Name it, and the sweep will see the name.
- **It cannot read a file over 4 MB**, the same cap the rules use. Rather than count such a file as
  scanned, it says which ones it skipped: `not read  1 file(s) over 4 MB`.

- **It cannot tell a shared word from a duplicated message.** More than three words is treated as prose and
  skipped, so a repeated sentence is a duplication finding (`SB4xx`), not an ontology candidate.
- **It cannot fail.** A sweep that gated a merge would be a sweep people route around, and every row here
  is a judgement the tool is not making.

## Where it sits

| Command | What it proves |
| --- | --- |
| `slopbuster sweep` | what the corpus contains: shared words, unit-bearing names, and the signals each lane can see |
| `slopbuster assurance` | which lane is answered with evidence, waived, debt, or missing |
| `slopbuster pipeline` | which capability is declared, and whether its check passes |
| `slopbuster check` | the score, the ratchet, and whether the invariants agree with their owners |

The sweep is the only one of the four that is allowed to be wrong about a row. It is also the only one that
reads the change against the rest of the tree, which is why it runs first.
