# Mutation lane

## Pick a scope you can afford

Whole-repo mutation runs are how this lane gets abandoned. Start with the directories that hold decisions:

```bash
npx stryker run --mutate "src/core/**/*.ts,src/rules/**/*.ts"
```

Then grow. A five-minute nightly run that people keep beats a two-hour run that gets disabled in week two.

## The floor

Record today's score, set the floor one point under it, and raise it when the score rises. This is the same
ratchet as the main score, for the same reason: a floor nobody can fail is decoration.

Stryker writes `mutation.json` when you ask for the json reporter. If you would rather read the artifact
than the exit code, use an artifact adapter:

```json
{
  "id": "mutation",
  "tier": "deep",
  "source": "artifact",
  "artifact": "reports/mutation/mutation.json",
  "parse": "specular-findings",
  "minimumScore": 60,
  "minScore": 60
}
```

## The traps

- **Equivalent mutants.** Some breaks cannot change behaviour. Stryker lets you exclude them in its own
  config, which is the right place: it is a reviewed file, not a comment in the source.
- **Slow tests make this unusable.** If the suite takes minutes, fix the suite first. Mutation testing
  multiplies suite time by the number of mutants.
- **A high score on trivial files proves nothing.** Do not pad the scope with code that has no branches.

## Report

Say the score, the floor, the scope, and how long it took. If the run is trimmed to changed lines, say
that too, because a trimmed run and a full run are different measurements.
