import '../rules/index.ts';
import type { Finding, Gate, GateOutcome, RuleContext, RulePart, RunContext } from '../core/types.ts';
import {
  allRules,
  effectiveBudgetBase,
  effectiveSeverity,
  effectiveWeight,
  isRuleEnabled,
  ruleOptionsFor,
} from '../core/registry.ts';
import { effectiveBudget, ruleScore, weightedMean } from '../core/score.ts';
import { isExempt, exemptionKeyOf, fileKeyOf } from '../core/baseline.ts';

export const NATIVE_GATE_ID = 'slop';

export function sourceLineCount(ctx: RunContext): number {
  let total = 0;
  for (const file of ctx.files) {
    if (!file.inScope || file.isDoc) continue;
    total += file.lines;
  }
  return total;
}

function ruleContextOf(ctx: RunContext): RuleContext {
  return {
    root: ctx.root,
    files: ctx.files,
    config: ctx.config,
    rule: ctx.rule,
    ruleOptions: ctx.ruleOptions,
    read: ctx.read,
    scan: ctx.scan,
    codeLines: ctx.codeLines,
    rel: ctx.rel,
  };
}

function runRules(ctx: RunContext): GateOutcome {
  const sourceLines = sourceLineCount(ctx);
  const parts: RulePart[] = [];
  const findings: Finding[] = [];
  const ruleContext = ruleContextOf(ctx);
  const exemptionHits = new Set<string>();
  for (const rule of allRules()) {
    if (!isRuleEnabled(rule, ctx.config)) continue;
    const produced = rule.check(ruleContext, ruleOptionsFor(rule, ctx.config)).filter((finding) => {
      if (ctx.baseline === null) return true;
      const exempt = isExempt({ ...finding, severity: effectiveSeverity(rule, ctx.config) }, ctx.baseline);
      if (exempt) exemptionHits.add(exemptionKeyOf(finding.rule, fileKeyOf(finding)));
      return !exempt;
    });
    const severity = effectiveSeverity(rule, ctx.config);
    const budget = effectiveBudget(effectiveBudgetBase(rule, ctx.config), rule.budgetMode, sourceLines);
    for (const finding of produced) findings.push({ ...finding, severity });
    parts.push({
      id: rule.id,
      title: rule.title,
      count: produced.length,
      score: ruleScore(rule.class, produced.length, budget),
      weight: effectiveWeight(rule, ctx.config),
      class: rule.class,
      budget,
    });
  }
  const score = weightedMean(parts.map((part) => ({ score: part.score, weight: part.weight })));
  const errors = findings.filter((finding) => finding.severity === 'error').length;
  const status = errors > 0 ? 'fail' : findings.length > 0 ? 'warn' : 'pass';
  return {
    status,
    score,
    findings,
    parts,
    exemptionHits: ctx.baseline === null ? [] : [...exemptionHits],
    metrics: {
      rules: parts.length,
      findings: findings.length,
      errors,
      sourceLines,
    },
  };
}

export function createNativeGate(): Gate {
  return {
    id: NATIVE_GATE_ID,
    title: 'Slop rules',
    kind: 'native',
    weight: 5,
    blocking: true,
    enabled: true,
    run: (ctx) => runRules(ctx),
  };
}
