import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineRule, finding } from '../core/registry.ts';
import type { Finding } from '../core/types.ts';
import { Matcher } from '../core/glob.ts';
import { makeLocator } from './helpers.ts';

defineRule({
  id: 'SB701',
  title: 'invariant-drift',
  category: 'invariants',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 3,
  summary: 'A fact with one declared owner has been copied somewhere and the copies disagree.',
  why: 'When the same fact lives in several files, an edit updates the copy the author was looking at. The others keep the old value, and the divergence is invisible until something behaves inconsistently in production.',
  fix: 'Change the copy back to the owner value, or move the fact so the owner is the only place it is written and everything else imports it.',
  check: (ctx) => {
    const rule = ctx.rule('SB701');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    const root = ctx.config.root;
    for (const invariant of ctx.config.invariants) {
      const pattern = new RegExp(invariant.pattern);
      const ownerPath = join(root, invariant.owner);
      if (!existsSync(ownerPath)) {
        output.push(
          finding(rule, `invariant ${invariant.id}: owner file ${invariant.owner} does not exist`, 'Point the invariant at the file that owns the fact, or delete the invariant.', {
            file: invariant.owner,
            line: 1,
          }),
        );
        continue;
      }
      const ownerText = readFileSync(ownerPath, 'utf8');
      const ownerMatch = pattern.exec(ownerText);
      if (ownerMatch === null) {
        output.push(
          finding(rule, `invariant ${invariant.id}: owner ${invariant.owner} does not match the declared pattern`, 'Either the pattern is wrong or the owner no longer owns this fact.', {
            file: invariant.owner,
            line: 1,
          }),
        );
        continue;
      }
      const canonical = ownerMatch[0];
      for (const glob of invariant.copies) {
        const matcher = new Matcher([glob]);
        for (const file of ctx.files) {
          if (!matcher.matchWithAncestors(file.path)) continue;
          if (file.path === invariant.owner.replaceAll('\\', '/')) continue;
          const text = ctx.read(file);
          pattern.lastIndex = 0;
          const copyMatch = pattern.exec(text);
          if (copyMatch === null) continue;
          if (copyMatch[0] === canonical) continue;
          const locator = makeLocator(text);
          output.push(
            finding(
              rule,
              `invariant ${invariant.id}: ${file.path} says ${JSON.stringify(copyMatch[0].slice(0, 40))} but ${invariant.owner} says ${JSON.stringify(canonical.slice(0, 40))}`,
              rule.fix,
              { file: file.path, line: locator(copyMatch.index) },
            ),
          );
        }
      }
    }
    return output;
  },
});
