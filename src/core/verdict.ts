import type { AdapterSkip, Finding, GateResult, RatchetViolation, Verdict } from './types.ts';
import { verdictOf } from './score.ts';

export interface VerdictInput {
  readonly results: readonly GateResult[];
  readonly findings: readonly Finding[];
  readonly ratchet: readonly RatchetViolation[];
  readonly score: number;
  readonly minScore: number;
  readonly strict: boolean;
  readonly adaptersSkipped: readonly AdapterSkip[];
  readonly noAdapters: boolean;
  readonly adapterCount: number;
  readonly noNative: boolean;
  readonly nativeGateId: string;
}

export interface VerdictOutput {
  readonly verdict: Verdict;
  readonly reasons: readonly string[];
  readonly unverified: readonly string[];
}

function blockingOf(rule: string, results: readonly GateResult[], nativeGateId: string): boolean {
  if (rule.startsWith('adapter:')) {
    const gate = results.find((result) => result.id === rule.slice('adapter:'.length));
    return gate?.blocking ?? true;
  }
  return results.find((result) => result.id === nativeGateId)?.blocking ?? true;
}

export function decideVerdict(input: VerdictInput): VerdictOutput {
  const reasons: string[] = [];
  const hard: RatchetViolation[] = [];
  const soft: RatchetViolation[] = [];
  for (const violation of input.ratchet) {
    const isNew = violation.kind === 'new' || violation.kind === 'grown';
    const downgraded = isNew && !blockingOf(violation.rule, input.results, input.nativeGateId);
    if (violation.severity !== 'error' || downgraded) {
      soft.push(violation);
      continue;
    }
    hard.push(violation);
  }
  for (const violation of hard) reasons.push(violation.message);
  for (const violation of soft) reasons.push(`not blocking: ${violation.message}`);

  const gateErrors = input.results.filter((result) => result.status === 'error' && result.blocking);
  for (const gate of gateErrors) {
    reasons.push(`gate ${gate.id} did not complete: ${gate.note ?? 'no detail'}`);
  }

  const warned =
    soft.length > 0 ||
    input.results.some((result) => result.status === 'warn') ||
    input.findings.some((finding) => finding.severity === 'warning');
  const belowFloor = input.score < input.minScore;
  if (belowFloor && hard.length === 0 && gateErrors.length === 0) {
    reasons.push(`score ${input.score.toFixed(1)} is below the ${input.minScore} minimum`);
  }
  const failing = hard.length > 0 || gateErrors.length > 0 || (input.strict && warned) || belowFloor;
  if (input.strict && warned && hard.length === 0 && gateErrors.length === 0) {
    reasons.push('strict mode: a warning fails the run');
  }

  const unverified: string[] = [];
  for (const skip of input.adaptersSkipped) unverified.push(`${skip.id}: ${skip.reason}`);
  if (input.noAdapters) unverified.push('all adapters were disabled with --no-adapters');
  if (input.adapterCount === 0) unverified.push('no adapter is configured, so only the built-in rules ran');
  if (input.noNative) unverified.push('the built-in slop rules were disabled with --no-native');

  return {
    verdict: verdictOf({ score: input.score, minScore: input.minScore, failing, warned }),
    reasons,
    unverified,
  };
}
