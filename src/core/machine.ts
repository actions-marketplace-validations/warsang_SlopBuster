export interface MachineTransition<State extends string, Event extends string> {
  readonly from: State;
  readonly event: Event;
  readonly to: State;
}

export interface Machine<State extends string, Event extends string> {
  readonly id: string;
  readonly initial: State;
  readonly states: readonly State[];
  readonly transitions: readonly MachineTransition<State, Event>[];
}

export interface ObservedEdge<State extends string> {
  readonly from: State;
  readonly to: State;
  readonly witness: string;
}

export type MachineViolationKind =
  | 'unknown-state'
  | 'nondeterministic'
  | 'unreachable-state'
  | 'unrealised-transition'
  | 'undeclared-transition';

export interface MachineViolation {
  readonly kind: MachineViolationKind;
  readonly message: string;
}

export interface Exploration<State extends string> {
  readonly reachable: readonly State[];
  readonly unreachable: readonly State[];
  readonly terminal: readonly State[];
}

const keyOf = <State extends string>(from: State, to: State): string => `${from}\u0000${to}`;

function transitionsFrom<State extends string, Event extends string>(
  machine: Machine<State, Event>,
  state: State,
): readonly MachineTransition<State, Event>[] {
  return machine.transitions.filter((transition) => transition.from === state);
}

export function exploreMachine<State extends string, Event extends string>(
  machine: Machine<State, Event>,
): Exploration<State> {
  const seen = new Set<State>([machine.initial]);
  const queue: State[] = [machine.initial];
  while (queue.length > 0) {
    const state = queue.shift() as State;
    for (const transition of transitionsFrom(machine, state)) {
      if (seen.has(transition.to)) continue;
      seen.add(transition.to);
      queue.push(transition.to);
    }
  }
  const reachable = machine.states.filter((state) => seen.has(state));
  const unreachable = machine.states.filter((state) => !seen.has(state));
  const terminal = reachable.filter((state) => transitionsFrom(machine, state).length === 0);
  return { reachable, unreachable, terminal };
}

function structuralViolations<State extends string, Event extends string>(
  machine: Machine<State, Event>,
): readonly MachineViolation[] {
  const violations: MachineViolation[] = [];
  const known = new Set<State>(machine.states);
  if (!known.has(machine.initial)) {
    violations.push({
      kind: 'unknown-state',
      message: `${machine.id}: the initial state ${machine.initial} is not one of its states`,
    });
  }
  for (const transition of machine.transitions) {
    for (const state of [transition.from, transition.to]) {
      if (known.has(state)) continue;
      violations.push({
        kind: 'unknown-state',
        message: `${machine.id}: a transition on ${transition.event} names ${state}, which is not a state of this machine`,
      });
    }
  }
  const events = new Set<string>();
  for (const transition of machine.transitions) {
    const key = `${transition.from}\u0000${transition.event}`;
    if (events.has(key)) {
      violations.push({
        kind: 'nondeterministic',
        message: `${machine.id}: ${transition.from} leaves on ${transition.event} twice, so no run can predict where it lands`,
      });
    }
    events.add(key);
  }
  for (const state of exploreMachine(machine).unreachable) {
    violations.push({
      kind: 'unreachable-state',
      message: `${machine.id}: ${state} is declared and no arrow reaches it, so it is a state nobody can enter`,
    });
  }
  return violations;
}

export function machineViolations<State extends string, Event extends string>(
  machine: Machine<State, Event>,
  observed: readonly ObservedEdge<State>[],
): readonly MachineViolation[] {
  const violations = [...structuralViolations(machine)];
  const known = new Set<State>(machine.states);
  for (const edge of observed) {
    for (const state of [edge.from, edge.to]) {
      if (known.has(state)) continue;
      violations.push({
        kind: 'unknown-state',
        message: `${machine.id}: the code reached ${state}, which is not a state of this machine (${edge.witness})`,
      });
    }
  }
  const realised = new Map<string, ObservedEdge<State>>();
  for (const edge of observed) {
    const key = keyOf(edge.from, edge.to);
    if (!realised.has(key)) realised.set(key, edge);
  }
  const drawn = new Map<string, MachineTransition<State, Event>>();
  for (const transition of machine.transitions) {
    const key = keyOf(transition.from, transition.to);
    if (!drawn.has(key)) drawn.set(key, transition);
  }
  for (const [key, transition] of drawn) {
    if (realised.has(key)) continue;
    violations.push({
      kind: 'unrealised-transition',
      message: `${machine.id}: the arrow ${transition.from} to ${transition.to} on ${transition.event} is drawn and no run produces it`,
    });
  }
  for (const [key, edge] of realised) {
    if (drawn.has(key)) continue;
    violations.push({
      kind: 'undeclared-transition',
      message: `${machine.id}: the code moves ${edge.from} to ${edge.to} and the machine does not name that arrow (${edge.witness})`,
    });
  }
  return violations;
}

export function reachedEveryState<State extends string, Event extends string>(
  machine: Machine<State, Event>,
  observed: readonly ObservedEdge<State>[],
): readonly State[] {
  const touched = new Set<State>();
  for (const edge of observed) {
    touched.add(edge.from);
    touched.add(edge.to);
  }
  return machine.states.filter((state) => !touched.has(state));
}
