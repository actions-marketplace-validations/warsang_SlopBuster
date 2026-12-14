import { defineRule, finding } from '../core/registry.ts';
import type { Finding } from '../core/types.ts';
import { codeFiles, commentBody, normalizeWhitespace } from './helpers.ts';

const PLACEHOLDER_PATTERNS: readonly { readonly pattern: RegExp; readonly label: string }[] = [
  { pattern: /\.{3,}\s*existing code\s*\.{0,3}/i, label: 'an "existing code" placeholder' },
  { pattern: /existing code (here|below|above|follows)/i, label: 'an "existing code" placeholder' },
  { pattern: /(rest|remainder|remaining) of (the )?(code|file|function|implementation)/i, label: 'a "rest of the code" placeholder' },
  { pattern: /your code here/i, label: 'a "your code here" placeholder' },
  { pattern: /(add|put|insert) (your )?(code|logic|implementation) here/i, label: 'an "add your code here" placeholder' },
  { pattern: /implementation (goes|belongs) here/i, label: 'an "implementation goes here" placeholder' },
  { pattern: /^(code|logic|implementation|details?)\s*(omitted|elided|removed|hidden)\b/i, label: 'an elided-implementation placeholder' },
  { pattern: /^\.{3,}$/, label: 'a bare ellipsis placeholder' },
  { pattern: /^(unchanged|no changes?|not changed|same as before|as before)\b/i, label: 'a "no change" placeholder' },
];

const NARRATION_PATTERN =
  /^(?:now|first|then|next|finally|also|added|adds|adding|removed|removes|removing|updated|updates|updating|changed|changes|changing|fixed|fixes|fixing|refactored|refactors|created|creates|we now|we then|this adds|this changes|this fixes|this introduces|here we|let'?s|lets|i'?ve|i have|we have|step\s+\d+)\b/i;

const BANNER_PATTERN = /^[-=*#/+_~]{5,}$/;

const AI_ATTRIBUTION_PATTERNS: readonly { readonly pattern: RegExp; readonly label: string }[] = [
  { pattern: /\bas an ai\b/i, label: '"as an AI"' },
  { pattern: /\bas a (large )?language model\b/i, label: '"as a language model"' },
  { pattern: /\bgenerated (by|with) (an? )?(ai|llm|gpt|claude|copilot|chatgpt|cursor)\b/i, label: 'AI generation note' },
  { pattern: /\bthis (code|file|function|change) was (generated|written|produced) by\b/i, label: 'AI authorship note' },
  { pattern: /\bco-authored-by:.*\b(claude|copilot|chatgpt|gpt|gemini|cursor|codex|devin)\b/i, label: 'AI co-author trailer' },
  { pattern: /\b(written|authored|suggested) by (claude|copilot|chatgpt|cursor|codex|gemini)\b/i, label: 'AI authorship note' },
  { pattern: /\bchatgpt said\b/i, label: 'chat transcript residue' },
  { pattern: /\bsure[,!] here('| i)?s\b/i, label: 'chat transcript residue' },
  { pattern: /\bhere('| i)?s the (updated|complete|new) (code|file|version)\b/i, label: 'chat transcript residue' },
];

defineRule({
  id: 'SB101',
  title: 'placeholder-comment',
  category: 'comments',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 3,
  summary: 'A comment stands in for code that was never written.',
  why: 'Placeholders such as "... existing code ..." or "your code here" are pasted into a file by a tool that did not finish the job. They read as if the work is done and behave as if it is not.',
  fix: 'Write the code, or delete the comment. If the work is genuinely deferred, replace it with a deferral that names its ceiling and its trigger (see SB104).',
  check: (ctx) => {
    const rule = ctx.rule('SB101');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      for (const comment of ctx.scan(file).comments) {
        const body = normalizeWhitespace(commentBody(comment));
        if (body === '') continue;
        const hit = PLACEHOLDER_PATTERNS.find((entry) => entry.pattern.test(body));
        if (hit === undefined) continue;
        output.push(
          finding(rule, `comment is ${hit.label}`, rule.fix, {
            file: file.path,
            line: comment.line,
            column: comment.column,
            evidence: comment.text,
          }),
        );
      }
    }
    return output;
  },
});

defineRule({
  id: 'SB102',
  title: 'narration-comment',
  category: 'comments',
  class: 'budgeted',
  severity: 'warning',
  weight: 1,
  budget: 8,
  budgetMode: 'per-kloc',
  summary: 'A comment narrates the change instead of explaining the code.',
  why: 'A comment that says what the author just did ("now we validate the input") is a commit message that landed in the wrong file. It goes stale on the next edit and describes history rather than behaviour.',
  fix: 'Delete it. If the behaviour needs explaining, put the reason in the code name, a test, the commit message, or a doc file.',
  check: (ctx) => {
    const rule = ctx.rule('SB102');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      for (const comment of ctx.scan(file).comments) {
        const body = normalizeWhitespace(commentBody(comment));
        if (body === '' || comment.kind === 'docstring') continue;
        if (!NARRATION_PATTERN.test(body)) continue;
        output.push(
          finding(rule, 'comment narrates the edit rather than the behaviour', rule.fix, {
            file: file.path,
            line: comment.line,
            column: comment.column,
            evidence: comment.text,
          }),
        );
      }
    }
    return output;
  },
});

defineRule({
  id: 'SB103',
  title: 'banner-comment',
  category: 'comments',
  class: 'advisory',
  severity: 'info',
  weight: 1,
  summary: 'A comment is a decorative rule of characters.',
  why: 'Banner lines add visual noise that no reader asked for and no test protects. They usually mark where a generated file was hand-patched.',
  fix: 'Delete the banner. If it separates sections, extract the section into a named function or module.',
  check: (ctx) => {
    const rule = ctx.rule('SB103');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      for (const comment of ctx.scan(file).comments) {
        const body = normalizeWhitespace(commentBody(comment));
        if (!BANNER_PATTERN.test(body)) continue;
        output.push(
          finding(rule, 'decorative banner comment', rule.fix, {
            file: file.path,
            line: comment.line,
            column: comment.column,
            evidence: comment.text,
          }),
        );
      }
    }
    return output;
  },
});

const TRIGGER_WORDS = /\b(until|when|once|before|after|because|unless|if|blocked|waiting)\b/i;
const OWNER_OR_ISSUE = /(\(|\[|@|#\d)/;

const PONYTAIL_MARKER_PREFIX = /^\s*(shortcut|ponytail)\b/i;

defineRule({
  id: 'SB104',
  title: 'deferral-without-trigger',
  category: 'comments',
  class: 'budgeted',
  severity: 'warning',
  weight: 1.5,
  budget: 10,
  budgetMode: 'per-kloc',
  summary: 'A deferral names no owner and no trigger to revisit it.',
  why: 'A bare TODO is a promise with no deadline and no owner. Ponytail\'s debt ledger (vendored at vendor/ponytail/skills/ponytail-debt/SKILL.md) shows these are exactly the entries that silently rot, while a deferral that names its ceiling and its upgrade path survives.',
  fix: 'Rewrite it as `shortcut: <the ceiling>, <the trigger to upgrade>` or `TODO(owner): <what>, <when>`. If nothing will trigger it, delete it or do it now.',
  options: [
    { name: 'markers', type: 'string[]', default: ['TODO', 'FIXME', 'HACK', 'XXX'], doc: 'Deferral keywords to check.' },
  ],
  check: (ctx, options) => {
    const rule = ctx.rule('SB104');
    if (rule === undefined) return [];
    const markers = Array.isArray(options.markers) ? (options.markers as string[]) : ['TODO', 'FIXME', 'HACK', 'XXX'];
    const markerPattern = new RegExp(`^\\s*(${markers.join('|')})\\b:?`, 'i');
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      for (const comment of ctx.scan(file).comments) {
        const body = normalizeWhitespace(commentBody(comment));
        if (body === '') continue;
        if (PONYTAIL_MARKER_PREFIX.test(body)) {
          const rest = body.replace(PONYTAIL_MARKER_PREFIX, '').replace(/^[:\s]+/, '');
          const parts = rest.split(/[,;]/);
          const ceiling = (parts[0] ?? '').trim();
          const trigger = parts.slice(1).join(',').trim();
          if (ceiling.length > 8 && trigger.length > 3) continue;
          const fault =
            ceiling.length <= 8
              ? 'names no ceiling, so nobody knows what was traded away'
              : 'no-trigger: it names no upgrade trigger, which is the entry that silently rots';
          output.push(
            finding(rule, `shortcut marker ${fault}`, 'write `shortcut: <the limit>, <what triggers the upgrade>`. Upstream ponytail calls the second fault `no-trigger` and counts it as the debt that rots.', {
              file: file.path,
              line: comment.line,
              column: comment.column,
              evidence: comment.text,
            }),
          );
          continue;
        }
        if (!markerPattern.test(body)) continue;
        if (TRIGGER_WORDS.test(body) && OWNER_OR_ISSUE.test(body)) continue;
        output.push(
          finding(rule, 'deferral names neither an owner nor a trigger', rule.fix, {
            file: file.path,
            line: comment.line,
            column: comment.column,
            evidence: comment.text,
          }),
        );
      }
    }
    return output;
  },
});

defineRule({
  id: 'SB105',
  title: 'emoji-in-code-comment',
  category: 'comments',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 1.5,
  summary: 'A source comment contains an emoji.',
  why: 'Emoji in a code comment is a reliable fingerprint of text pasted from a chat window. It also breaks plain-text review, grep, and diff tooling.',
  fix: 'Delete the emoji. Keep it in your chat, your release notes, or your product copy.',
  check: (ctx) => {
    const rule = ctx.rule('SB105');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      for (const comment of ctx.scan(file).comments) {
        const match = /\p{Extended_Pictographic}/u.exec(comment.text);
        if (match === null) continue;
        output.push(
          finding(rule, `comment contains the emoji ${JSON.stringify(match[0])}`, rule.fix, {
            file: file.path,
            line: comment.line,
            column: comment.column,
            evidence: comment.text,
          }),
        );
      }
    }
    return output;
  },
});

defineRule({
  id: 'SB106',
  title: 'ai-attribution-in-source',
  category: 'comments',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 2,
  summary: 'Source code contains text written for a human in a chat, not for a compiler.',
  why: 'Lines such as "as an AI" or "here is the updated file" mean transcript text reached the tree. At best it is noise; at worst it is a fragment of conversation that a reviewer will read as documentation.',
  fix: 'Delete the text. Record AI involvement in the commit trailer, where it belongs and where it can be audited.',
  check: (ctx) => {
    const rule = ctx.rule('SB106');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      const scan = ctx.scan(file);
      for (const comment of scan.comments) {
        const hit = AI_ATTRIBUTION_PATTERNS.find((entry) => entry.pattern.test(comment.text));
        if (hit === undefined) continue;
        output.push(
          finding(rule, `comment carries ${hit.label}`, rule.fix, {
            file: file.path,
            line: comment.line,
            column: comment.column,
            evidence: comment.text,
          }),
        );
      }
      for (const segment of scan.strings) {
        if (segment.kind === 'regex') continue;
        const hit = AI_ATTRIBUTION_PATTERNS.find((entry) => entry.pattern.test(segment.text));
        if (hit === undefined) continue;
        output.push(
          finding(rule, `string literal carries ${hit.label}`, rule.fix, {
            file: file.path,
            line: segment.line,
            column: segment.column,
            evidence: segment.text,
          }),
        );
      }
    }
    return output;
  },
});
