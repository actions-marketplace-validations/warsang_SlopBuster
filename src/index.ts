import '../src/rules/index.ts';

export { runEngine } from './core/engine.ts';
export type { EngineOptions, EngineResult } from './core/engine.ts';
export { defineRule, allRules, rulesById } from './core/registry.ts';
export { runExec, resolveBin, commandExists } from './core/exec.ts';
export { walk, languageOf, DEFAULT_IGNORE } from './core/walk.ts';
export { Matcher, compilePattern } from './core/glob.ts';
export { scanSource } from './core/lex.ts';
export { ruleScore, effectiveBudget, weightedMean, toPercent } from './core/score.ts';
export {
  buildBaseline,
  evaluateRatchet,
  pruneBaseline,
  readBaseline,
  serializeBaseline,
  emptyBaseline,
} from './core/baseline.ts';
export { partitionFindings } from './core/partition.ts';
export { parseOutput } from './core/parsers.ts';
export { presetAdapters, healthScannerAdapters, scaffoldAdapters } from './core/adapters.ts';
export { loadUserConfig, resolveConfig, validateUserConfig } from './core/config.ts';
export { renderText } from './report/text.ts';
export { renderJson, renderSarif, renderMarkdown } from './report/formats.ts';
export type * from './core/types.ts';
