import type { BudgetMode, RuleClass } from './types.ts';

export const ADVISORY_FLOOR = 0.75;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function effectiveBudget(
  base: number,
  mode: BudgetMode,
  sourceLines: number,
): number {
  if (mode === 'absolute') return Math.max(base, 0);
  const scaled = Math.ceil((base * Math.max(sourceLines, 500)) / 1000);
  return Math.max(1, scaled);
}

export function ruleScore(ruleClass: RuleClass, count: number, budget: number): number {
  if (ruleClass === 'zero-tolerance') return count === 0 ? 1 : 0;
  if (ruleClass === 'advisory') {
    const pressure = clamp(count / 4, 0, 1);
    return clamp(1 - (1 - ADVISORY_FLOOR) * pressure, ADVISORY_FLOOR, 1);
  }
  if (budget <= 0) return count === 0 ? 1 : 0;
  return clamp(1 - count / budget, 0, 1);
}

export function weightedMean(items: readonly { readonly score: number; readonly weight: number }[]): number {
  let weightSum = 0;
  let scoreSum = 0;
  for (const item of items) {
    if (item.weight <= 0) continue;
    weightSum += item.weight;
    scoreSum += item.score * item.weight;
  }
  if (weightSum === 0) return 1;
  return clamp(scoreSum / weightSum, 0, 1);
}

export function toPercent(ratio: number): number {
  return Math.round(clamp(ratio, 0, 1) * 1000) / 10;
}

export function verdictOf(input: {
  readonly score: number;
  readonly minScore: number;
  readonly failing: boolean;
  readonly warned: boolean;
}): 'pass' | 'warn' | 'fail' {
  if (input.failing) return 'fail';
  if (input.score < input.minScore) return 'fail';
  if (input.warned) return 'warn';
  return 'pass';
}
