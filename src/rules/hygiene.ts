import { defineRule, finding } from '../core/registry.ts';
import type { Finding } from '../core/types.ts';
import { isCodeDialect } from '../core/dialects.ts';
import { codeFiles, makeLocator, normalizeWhitespace, sourceFiles } from './helpers.ts';

const SUPPRESSION_PATTERNS: readonly { readonly pattern: RegExp; readonly label: string }[] = [
  { pattern: /\beslint-disable(-next-line|-line)?\b/, label: 'eslint-disable' },
  { pattern: /@ts-(ignore|nocheck|expect-error)\b/, label: 'TypeScript suppression' },
  { pattern: /#\s*type:\s*ignore\b/, label: 'type: ignore' },
  { pattern: /#\s*noqa\b/, label: 'noqa' },
  { pattern: /#\s*pylint:\s*disable\b/, label: 'pylint disable' },
  { pattern: /\bbiome-ignore\b/, label: 'biome-ignore' },
  { pattern: /\bprettier-ignore\b/, label: 'prettier-ignore' },
  { pattern: /\bistanbul ignore\b/, label: 'istanbul ignore' },
  { pattern: /\bv8 ignore\b/, label: 'v8 ignore' },
  { pattern: /\bNOLINT\b/, label: 'NOLINT' },
  { pattern: /#\s*nosec\b/, label: 'nosec' },
  { pattern: /\bswiftlint:(disable|enable)\b/, label: 'swiftlint directive' },
  { pattern: /@SuppressWarnings/, label: 'SuppressWarnings' },
  { pattern: /\bphpstan-ignore\b/, label: 'phpstan-ignore' },
  { pattern: /\bgolangci-lint:.*disable\b/, label: 'golangci-lint directive' },
  { pattern: /allow\(dead_code\)|allow\(unused/, label: 'Rust allow attribute' },
];

const STRAY_NAMES: readonly RegExp[] = [
  /\.orig$/,
  /\.rej$/,
  /\.bak$/,
  /\.backup$/,
  /\.old$/,
  /\.swp$/,
  /\.swo$/,
  /~$/,
  /^(Untitled|untitled)(\s?\d+)?(\.[A-Za-z0-9]+)?$/,
  /^\.DS_Store$/,
  /^Thumbs\.db$/,
  /^desktop\.ini$/,
  /^\.env(\.local|\.development|\.production)?$/,
  /^id_(rsa|ed25519|dsa)$/,
  /\s\(\d+\)(\.[A-Za-z0-9]+)?$/,
  /\scopy(\s?\d+)?(\.[A-Za-z0-9]+)?$/,
  /^scratch(\.[A-Za-z0-9]+)?$/,
  /^tmp(\.[A-Za-z0-9]+)?$/,
  /^(test|tmp)\d+(\.[A-Za-z0-9]+)?$/,
  /^foo(\.[A-Za-z0-9]+)?$/,
];

const CREDENTIAL_PATTERNS: readonly { readonly pattern: RegExp; readonly label: string }[] = [
  { pattern: /AKIA[0-9A-Z]{16}/, label: 'AWS access key id' },
  { pattern: /-----BEGIN (RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/, label: 'private key block' },
  { pattern: /\bghp_[A-Za-z0-9]{30,}/, label: 'GitHub personal access token' },
  { pattern: /\bgithub_pat_[A-Za-z0-9_]{30,}/, label: 'GitHub fine-grained token' },
  { pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}/, label: 'Slack token' },
  { pattern: /\bAIza[0-9A-Za-z_-]{35}/, label: 'Google API key' },
  { pattern: /\bsk-(ant-|proj-)?[A-Za-z0-9_-]{24,}/, label: 'API secret key' },
  { pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/, label: 'JSON web token' },
  { pattern: /\bnpm_[A-Za-z0-9]{30,}/, label: 'npm token' },
  { pattern: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/, label: 'SendGrid key' },
];

const PLACEHOLDER_VALUES = /^(x{3,}|y{3,}|changeme|change-me|your[-_]|placeholder|example|dummy|test|fake|redacted|todo|\$\{|<|\*{3,})/i;

defineRule({
  id: 'SB301',
  title: 'suppression-comment',
  category: 'hygiene',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 4,
  summary: 'The code silences a checker instead of satisfying it.',
  why: 'A suppression converts a finding a tool would have reported into accepted debt that nobody counts. It is the single most reliable signal that a change made a gate green without making the code right, and it is unreviewable by design.',
  fix: 'Fix the violation. If the code genuinely cannot satisfy the rule, raise it with the maintainer and put the finding in the reviewed ledger (`slopbuster.baseline.json`) where the count is visible and auditable, never inline.',
  check: (ctx) => {
    const rule = ctx.rule('SB301');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      const scan = ctx.scan(file);
      for (const comment of scan.comments) {
        const text = normalizeWhitespace(comment.text);
        const hit = SUPPRESSION_PATTERNS.find((entry) => entry.pattern.test(text));
        if (hit === undefined) continue;
        output.push(
          finding(rule, `inline suppression: ${hit.label}`, rule.fix, {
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
  id: 'SB601',
  title: 'stray-file',
  category: 'hygiene',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 2,
  summary: 'The tree contains an editor artifact, a scratch file, or a committed secret file.',
  why: 'Files such as `*.orig`, `Untitled 2.ts`, `x copy.py` and `.env` leak local state into the repository. They are never imported, never tested, and never deleted.',
  fix: 'Delete the file. Add its pattern to `.gitignore` if your tools keep producing it.',
  check: (ctx) => {
    const rule = ctx.rule('SB601');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of ctx.files) {
      const name = file.path.split('/').pop() ?? file.path;
      const hit = STRAY_NAMES.find((pattern) => pattern.test(name));
      if (hit === undefined) continue;
      output.push(
        finding(rule, 'stray or artifact file in the tree', rule.fix, {
          file: file.path,
          line: 1,
        }),
      );
    }
    return output;
  },
});

defineRule({
  id: 'SB602',
  title: 'whitespace-slop',
  category: 'hygiene',
  class: 'budgeted',
  severity: 'info',
  weight: 0.5,
  budget: 6,
  budgetMode: 'per-kloc',
  summary: 'Lines carry trailing whitespace, the file has no final newline, or the indentation is mixed.',
  why: 'Whitespace noise creates diff churn that hides the real change in review, and mixed line endings break tools that read the file line by line.',
  fix: 'Run the project formatter once over the file, then commit the formatting separately from the behaviour change.',
  check: (ctx) => {
    const rule = ctx.rule('SB602');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of codeFiles(ctx)) {
      const text = ctx.read(file);
      if (text.includes('\r\n') && /[^\r]\n/.test(text)) {
        output.push(finding(rule, 'mixed line endings in one file', rule.fix, { file: file.path, line: 1 }));
      }
      if (!text.endsWith('\n')) {
        output.push(
          finding(rule, 'file does not end with a newline', rule.fix, {
            file: file.path,
            line: Math.max(1, file.lines),
          }),
        );
      }
      const lines = text.split('\n');
      let trailing = -1;
      let tabs = -1;
      let spaces = -1;
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] as string;
        if (trailing === -1 && /[ \t]+$/.test(line) && line.trim() !== '') trailing = index;
        if (tabs === -1 && /^\t+\S/.test(line)) tabs = index;
        if (spaces === -1 && /^ {2,}\S/.test(line)) spaces = index;
      }
      if (trailing !== -1) {
        output.push(
          finding(rule, 'trailing whitespace', rule.fix, {
            file: file.path,
            line: trailing + 1,
            evidence: lines[trailing],
          }),
        );
      }
      if (tabs !== -1 && spaces !== -1) {
        output.push(
          finding(rule, 'mixed tab and space indentation', rule.fix, {
            file: file.path,
            line: Math.min(tabs, spaces) + 1,
          }),
        );
      }
    }
    return output;
  },
});

defineRule({
  id: 'SB603',
  title: 'credential-literal',
  category: 'hygiene',
  class: 'zero-tolerance',
  severity: 'error',
  weight: 4,
  summary: 'A file contains something shaped like a live credential.',
  why: 'A committed key is compromised the moment it is pushed. Deleting it in a later commit does not help: the value stays in history and in every clone.',
  fix: 'Revoke the credential, rotate it, read it from the environment, and add the value to your secret scanner so it cannot return.',
  check: (ctx) => {
    const rule = ctx.rule('SB603');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of ctx.files) {
      const readable =
        file.language !== 'other' ||
        isCodeDialect(file.dialect) ||
        /\.(env|ini|toml|yml|yaml|properties|txt)$/i.test(file.path);
      if (!readable) continue;
      const text = ctx.read(file);
      const locator = makeLocator(text);
      for (const pattern of CREDENTIAL_PATTERNS) {
        const match = pattern.pattern.exec(text);
        if (match === null) continue;
        if (match[0].length < 12) continue;
        output.push(
          finding(rule, `possible ${pattern.label}`, rule.fix, {
            file: file.path,
            line: locator(match.index),
            evidence: `${match[0].slice(0, 8)}…`,
          }),
        );
      }
    }
    return output;
  },
});

const GENERIC_SECRET = /(?<key>api[_-]?key|apikey|secret|password|passwd|token|private[_-]?key)\s*[:=]\s*["'`](?<value>[^"'`\s]{12,})["'`]/gi;

defineRule({
  id: 'SB604',
  title: 'hardcoded-secret',
  category: 'hygiene',
  class: 'budgeted',
  severity: 'error',
  weight: 2,
  budget: 0,
  summary: 'A key, password or token is assigned a string literal.',
  why: 'A literal secret in source is permanent once committed, and it is invisible in review because the key name looks like configuration.',
  fix: 'Read the value from the environment or a secret manager. If the literal is a fixture, name it as one and record it in the ledger with a reason.',
  check: (ctx) => {
    const rule = ctx.rule('SB604');
    if (rule === undefined) return [];
    const output: Finding[] = [];
    for (const file of sourceFiles(ctx)) {
      const text = ctx.read(file);
      const locator = makeLocator(text);
      GENERIC_SECRET.lastIndex = 0;
      let match = GENERIC_SECRET.exec(text);
      while (match !== null) {
        const value = match.groups?.value ?? '';
        if (PLACEHOLDER_VALUES.test(value)) {
          match = GENERIC_SECRET.exec(text);
          continue;
        }
        output.push(
          finding(rule, `hardcoded value for ${match.groups?.key ?? 'a secret'}`, rule.fix, {
            file: file.path,
            line: locator(match.index),
            evidence: `${match.groups?.key ?? ''}=${value.slice(0, 4)}…`,
          }),
        );
        match = GENERIC_SECRET.exec(text);
      }
    }
    return output;
  },
});
