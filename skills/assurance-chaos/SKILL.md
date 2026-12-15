---
name: assurance-chaos
description: >-
  Adopt or waive the chaos lane. Use when the system calls a service, database or filesystem it assumes is
  available, or when the ledger says chaos is missing or waived.
license: MIT
---

A fake in a unit test never fails at the wrong moment. Chaos does: it removes something the code assumes is
there and checks the degradation is the one you designed, not the one that happens.

Read `guide.md` for how to choose the fault and assert the degradation.

## Decide first

Adopt when a run depends on something outside the process: a database, a network service, a disk, an
environment it did not create.

Waive when a run needs nothing it did not bring. Zero dependencies is a real answer, and a good one — but
read the code before claiming it. A tool with no library dependencies still spawns external binaries, and
a binary that was resolved once and used later can stop being runnable in between. If the process boundary
is real, this lane applies even though `package.json` is empty.

## When you adopt

Two things, together: the fault (what is removed, and when) and the expected degradation (retry bounded,
fail fast, serve a stale answer). The second is the assertion. A chaos test with only a fault and no
expectation is an outage you scheduled.

## Done means

For a degradation test the direction is inverted, and getting it backwards fails review: the assertion
*passes because the fault is present*. What proves something is the control — remove the fault, and the
assertion must go the other way. If the test reads the same with and without the fault, it asserts nothing
about the fault.

## Boundary

Chaos belongs somewhere it can break something. A unit test with a stubbed failure is a fault-injection
unit test, which is fine and is not this lane. Say which you did.

## Set it up

**TypeScript.** Kill a dependency at the boundary the code actually uses, one at a time:

```ts
test('the cache being down degrades to the database', async () => {
  const service = createService({ cache: new DownCache(), db: realDb });
  await expect(service.getUser('1')).resolves.toMatchObject({ id: '1' });
});
```

**Python.** Same shape with a failing double:

```python
def test_cache_down_falls_back_to_database(service):
    service.cache = DownCache()
    assert service.get_user("1")["id"] == "1"
```

Then assert the thing you claimed in the plan: a fallback, a retry, or a documented 503. A suite that
proves the code throws a 500 is a true finding, not a passing test.

```json
{
  "chaos": {
    "evidence": ["test/chaos"],
    "check": ["npx", "vitest", "run", "test/chaos"]
  }
}
```

Trap: chaos against a production environment. This capability is for tests, and the production version
needs a budget and an incident channel first.
