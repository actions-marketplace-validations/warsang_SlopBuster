---
name: pipeline-statechart
description: >-
  Give every stateful feature a machine definition, and test the transitions instead of the branches.
  Use when a feature has stages, a retry, a wizard, a checkout or an approval flow, or when
  `slopbuster pipeline` reports statechart as missing.
license: MIT
---

A stateful feature written as a pile of booleans is where generated code fails worst. `isLoading &&
!isError && hasData` has eight combinations, three of which are impossible and one of which ships. A
state machine names the states, names the events, and makes the impossible combinations unrepresentable.

The second benefit is the one people forget: the machine is a test oracle. Every path through it is a
case, and the tests can be generated from the graph instead of invented from the branches.

## TypeScript track

```bash
npm i xstate
npm i -D @xstate/test
```

```ts
// apps/web/src/checkout.machine.ts
import { createMachine } from 'xstate';

export const checkout = createMachine({
  id: 'checkout',
  initial: 'cart',
  states: {
    cart: { on: { SUBMIT: 'validating' } },
    validating: { on: { VALID: 'paying', INVALID: 'cart' } },
    paying: { on: { PAID: 'done', DECLINED: 'cart' } },
    done: { type: 'final' },
  },
});
```

The component reads `state.value` and never keeps its own flags. The test walks the machine:

```ts
import { createModel } from '@xstate/test';
import { checkout } from './checkout.machine';

const model = createModel(checkout).withEvents({
  SUBMIT: { exec: () => driver.submit() },
  VALID: { exec: () => driver.confirmValid() },
  PAID: { exec: () => driver.pay() },
});

test('every path through checkout', async () => {
  await model.test(path => path.walk(driver));
});
```

## Python track

```bash
pip install python-statemachine pytest
```

```python
# app/orders/machine.py
from statemachine import State, StateMachine

class Order(StateMachine):
    draft = State(initial=True)
    placed = State()
    paid = State()
    cancelled = State(final=True)

    place = draft.to(placed)
    pay = placed.to(paid)
    cancel = draft.to(cancelled) | placed.to(cancelled)
```

```python
import pytest
from app.orders.machine import Order

@pytest.mark.parametrize("path", [["place", "pay"], ["cancel"], ["place", "cancel"]])
def test_each_path_ends_where_the_machine_says(path):
    order = Order()
    for event in path:
        getattr(order, event)()
    place = Order()
    for event in path:
        getattr(place, event)()
    assert place.current_state.id == order.current_state.id
```

## Declare it

```json
{
  "pipeline": {
    "required": ["statechart"],
    "statechart": {
      "evidence": ["apps/web/src/checkout.machine.ts", "apps/web/src/checkout.machine.test.ts"],
      "check": ["node", "scripts/check-machines.mjs"]
    }
  }
}
```

`check-machines.mjs` should parse every `*.machine.ts`, assert a test file exists next to it, and assert
no unreachable state exists. A machine nobody walks is a diagram.

## Done means

- The component or handler has no boolean flags of its own left.
- Every state is reachable, and every terminal state is intended.
- A test walks the paths, and deleting the machine breaks the build.

## Boundary

A state machine models what you thought of. It does not prove the real system cannot enter a state you
never named, and it does not stop two concurrent requests interleaving. That is the model runbook, and it
is worth doing only after this one, because the machine tells you which invariant to model.
