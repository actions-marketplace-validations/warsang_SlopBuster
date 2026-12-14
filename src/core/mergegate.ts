export const GREEN_STATES: ReadonlySet<string> = new Set(['SUCCESS', 'NEUTRAL']);

export interface StatusCheck {
  readonly name?: string | undefined;
  readonly context?: string | undefined;
  readonly state?: string | undefined;
  readonly status?: string | undefined;
  readonly conclusion?: string | undefined;
  readonly __typename?: string | undefined;
  readonly startedAt?: string | undefined;
  readonly createdAt?: string | undefined;
  readonly completedAt?: string | undefined;
}

export interface PullRequestView {
  readonly number?: number | undefined;
  readonly title?: string | undefined;
  readonly state?: string | undefined;
  readonly url?: string | undefined;
  readonly mergeable?: string | undefined;
  readonly statusCheckRollup?: readonly StatusCheck[] | undefined;
}

export interface CheckVerdict {
  readonly name: string;
  readonly state: string;
  readonly green: boolean;
  readonly required: boolean;
}

export interface MergeGateResult {
  readonly ok: boolean;
  readonly lines: readonly string[];
  readonly checks: readonly CheckVerdict[];
  readonly unreported: readonly string[];
}

export function stateOf(check: StatusCheck | null): string {
  if (check === null) return 'missing';
  if (check.__typename === 'StatusContext') return check.state ?? 'UNKNOWN';
  if (check.status !== 'COMPLETED') return check.status ?? 'PENDING';
  return check.conclusion ?? 'UNKNOWN';
}

function timestampOf(check: StatusCheck): number {
  const value = check.startedAt ?? check.createdAt ?? check.completedAt;
  if (typeof value !== 'string') return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function latestCheck(rollup: readonly StatusCheck[], name: string): StatusCheck | null {
  const matches = rollup.filter((check) => (check.name ?? check.context) === name);
  if (matches.length === 0) return null;
  return [...matches].sort((left, right) => timestampOf(right) - timestampOf(left))[0] ?? null;
}

function asPullRequest(value: PullRequestView | null | undefined): PullRequestView {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

export function evaluatePullRequest(
  input: PullRequestView | null | undefined,
  required: readonly string[],
): MergeGateResult {
  const pr = asPullRequest(input);
  const lines: string[] = [];
  const checks: CheckVerdict[] = [];
  const unreported: string[] = [];
  let ok = true;

  if (pr.state !== undefined && pr.state !== 'OPEN') {
    ok = false;
    lines.push(`state: ${pr.state} (must be OPEN)`);
  }
  if (pr.mergeable !== undefined && pr.mergeable !== 'MERGEABLE') {
    ok = false;
    lines.push(`mergeable: ${pr.mergeable} (must be MERGEABLE)`);
  }

  const rollup = Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : [];
  if (rollup.length === 0) {
    ok = false;
    lines.push('checks: none reported (every required check must be green)');
  }

  const requiredSet = new Set(required);
  const names = [...new Set(rollup.map((check) => check.name ?? check.context ?? 'check'))];
  for (const name of names) {
    const newest = latestCheck(rollup, name);
    const state = stateOf(newest);
    const green = GREEN_STATES.has(state);
    const isRequired = requiredSet.has(name);
    if (!green && (isRequired || required.length === 0)) ok = false;
    checks.push({ name, state, green, required: isRequired });
  }

  for (const name of required) {
    const check = latestCheck(rollup, name);
    const state = stateOf(check);
    if (check === null) unreported.push(name);
    if (!GREEN_STATES.has(state)) {
      ok = false;
      lines.push(`FAIL required ${name}: ${state}`);
    }
  }

  for (const check of checks) {
    lines.push(`${check.green ? 'ok  ' : 'FAIL'} ${check.name}: ${check.state}`);
  }

  return { ok, lines, checks, unreported };
}
