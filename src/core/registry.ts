import { ConfigError } from './errors.ts';
import type { Finding, ResolvedConfig, Rule, RuleOptions, SourceFile } from './types.ts';

export const RULE_ID_PATTERN = /^SB\d{3}$/;

const registry = new Map<string, Rule>();

export function defineRule(spec: {
  readonly id: string;
  readonly title: string;
  readonly category: Rule['category'];
  readonly class: Rule['class'];
  readonly severity: Rule['severity'];
  readonly weight: number;
  readonly summary: string;
  readonly why: string;
  readonly fix: string;
  readonly budget?: number | undefined;
  readonly budgetMode?: Rule['budgetMode'] | undefined;
  readonly appliesTo?: ((file: SourceFile) => boolean) | undefined;
  readonly options?: Rule['options'] | undefined;
  readonly check: Rule['check'];
}): Rule {
  if (!RULE_ID_PATTERN.test(spec.id)) {
    throw new ConfigError(`rule id "${spec.id}" must match SB plus three digits`);
  }
  if (registry.has(spec.id)) {
    throw new ConfigError(`rule id "${spec.id}" is defined twice`);
  }
  if (!Number.isFinite(spec.weight) || spec.weight <= 0) {
    throw new ConfigError(`rule ${spec.id} needs a positive weight`);
  }
  if (!Number.isFinite(spec.weight) || spec.weight > 100) {
    throw new ConfigError(`rule ${spec.id} weight must be at most 100`);
  }
  if (spec.summary.trim() === '' || spec.why.trim() === '' || spec.fix.trim() === '') {
    throw new ConfigError(`rule ${spec.id} needs a summary, a why and a fix`);
  }
  const rule: Rule = {
    id: spec.id,
    title: spec.title,
    category: spec.category,
    class: spec.class,
    severity: spec.severity,
    weight: spec.weight,
    summary: spec.summary,
    why: spec.why,
    fix: spec.fix,
    budget: spec.budget ?? 1,
    budgetMode: spec.budgetMode ?? 'absolute',
    appliesTo: spec.appliesTo ?? ((_file: SourceFile): boolean => true),
    options: spec.options ?? [],
    check: spec.check,
  };
  registry.set(rule.id, rule);
  return rule;
}

export function allRules(): readonly Rule[] {
  return [...registry.values()].sort((left, right) => (left.id < right.id ? -1 : 1));
}

export const rulesById: ReadonlyMap<string, Rule> = registry;

export function ruleOptionsFor(rule: Rule, config: ResolvedConfig): RuleOptions {
  const user = config.rules[rule.id];
  const merged: Record<string, unknown> = {};
  for (const option of rule.options) merged[option.name] = option.default;
  for (const option of rule.options) {
    const declared = user?.options?.[option.name];
    if (declared === undefined) continue;
    merged[option.name] = coerceOption(rule.id, option, declared);
  }
  return merged;
}

function coerceOption(ruleId: string, option: Rule['options'][number], value: unknown): unknown {
  if (option.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new ConfigError(`rules.${ruleId}.options.${option.name} must be a number`);
    }
    return value;
  }
  if (option.type === 'boolean') {
    if (typeof value !== 'boolean') {
      throw new ConfigError(`rules.${ruleId}.options.${option.name} must be true or false`);
    }
    return value;
  }
  if (option.type === 'string') {
    if (typeof value !== 'string') {
      throw new ConfigError(`rules.${ruleId}.options.${option.name} must be a string`);
    }
    return value;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new ConfigError(`rules.${ruleId}.options.${option.name} must be an array of strings`);
  }
  return value;
}

export function isRuleEnabled(rule: Rule, config: ResolvedConfig): boolean {
  return config.rules[rule.id]?.enabled ?? true;
}

export function effectiveSeverity(rule: Rule, config: ResolvedConfig): Rule['severity'] {
  return config.rules[rule.id]?.severity ?? rule.severity;
}

export function effectiveWeight(rule: Rule, config: ResolvedConfig): number {
  return config.rules[rule.id]?.weight ?? rule.weight;
}

export function effectiveBudgetBase(rule: Rule, config: ResolvedConfig): number {
  return config.rules[rule.id]?.budget ?? rule.budget;
}

export function finding(
  rule: Rule,
  message: string,
  hint: string,
  where: {
    readonly file?: string | undefined;
    readonly line?: number | undefined;
    readonly column?: number | undefined;
    readonly evidence?: string | undefined;
  } = {},
): Finding {
  return {
    rule: rule.id,
    severity: rule.severity,
    message,
    hint,
    file: where.file,
    line: where.line,
    column: where.column,
    evidence: where.evidence === undefined ? undefined : truncate(where.evidence, 160),
  };
}

export function truncate(text: string, limit: number): string {
  const flattened = text.replace(/\s+/g, ' ').trim();
  return flattened.length <= limit ? flattened : `${flattened.slice(0, limit - 1)}…`;
}
