import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSURANCE_LANES } from '../src/core/assurance.ts';
import { PIPELINE_CAPABILITIES } from '../src/core/pipeline.ts';

const SKILLS = fileURLToPath(new URL('../skills/', import.meta.url));

interface Frontmatter {
  readonly name: string;
  readonly description: string;
  readonly license: string | undefined;
  readonly body: string;
}

function readSkill(directory: string): Frontmatter {
  const text = readFileSync(join(SKILLS, directory, 'SKILL.md'), 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  assert.ok(match, `${directory}/SKILL.md has no frontmatter block`);
  const head = match[1] ?? '';
  const body = match[2] ?? '';
  const name = /^name:\s*(.+)$/m.exec(head)?.[1]?.trim();
  assert.ok(name, `${directory}/SKILL.md frontmatter has no name`);
  const license = /^license:\s*(.+)$/m.exec(head)?.[1]?.trim();
  return { name, description: head, license, body };
}

const DIRECTORIES = readdirSync(SKILLS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => existsSync(join(SKILLS, name, 'SKILL.md')));

test('every skill directory declares a name that matches its directory', () => {
  for (const directory of DIRECTORIES) {
    const skill = readSkill(directory);
    assert.equal(skill.name, directory, `${directory}/SKILL.md declares name ${skill.name}`);
  }
});

test('every skill has a description that says when to use it', () => {
  for (const directory of DIRECTORIES) {
    const skill = readSkill(directory);
    assert.match(skill.description, /description:/, `${directory} has no description key`);
    assert.match(skill.description, /Use (when|on)/, `${directory} does not say when to use it`);
  }
});

test('every skill declares its licence, because these ship inside a project people copy', () => {
  for (const directory of DIRECTORIES) {
    const skill = readSkill(directory);
    assert.equal(skill.license, 'MIT', `${directory} does not declare license: MIT`);
  }
});

test('every assurance lane has a skill that names it', () => {
  for (const lane of ASSURANCE_LANES) {
    const directory = `assurance-${lane}`;
    assert.ok(
      DIRECTORIES.includes(directory),
      `the ${lane} lane needs a skill: nothing else tells an agent how to decide it`,
    );
    const skill = readSkill(directory);
    assert.match(skill.body, new RegExp(`\`?${lane}\`?`), `${directory} never names its lane`);
  }
});

test('a lane skill carries a guide, which is where the method lives', () => {
  for (const lane of ASSURANCE_LANES) {
    const guide = join(SKILLS, `assurance-${lane}`, 'guide.md');
    assert.ok(existsSync(guide), `assurance-${lane} has no guide.md`);
    assert.ok(readFileSync(guide, 'utf8').length > 500, `assurance-${lane}/guide.md is too thin to be a method`);
  }
});

test('the dispatcher routes to all six lanes, so none of them is unreachable', () => {
  const dispatcher = readSkill('assurance');
  for (const lane of ASSURANCE_LANES) {
    assert.match(dispatcher.body, new RegExp(`assurance-${lane}`), `the dispatcher does not route to ${lane}`);
  }
  assert.match(dispatcher.body, /slopbuster assurance/, 'the dispatcher never tells the agent to read the ledger');
});

test('a lane skill says how the lane is proven, not just what it is', () => {
  for (const lane of ASSURANCE_LANES) {
    const skill = readSkill(`assurance-${lane}`);
    assert.match(skill.body, /## Done means/, `assurance-${lane} never says what finished looks like`);
    assert.match(skill.body, /## Boundary/, `assurance-${lane} never says what it does not prove`);
  }
});

test('every pipeline capability has a runbook that carries its config example', () => {
  for (const capability of PIPELINE_CAPABILITIES) {
    const candidates = [`pipeline-${capability}`, `assurance-${capability}`];
    const directory = candidates.find((name) => DIRECTORIES.includes(name));
    assert.ok(directory, `no skill directory for the ${capability} capability`);
    const skill = readSkill(directory);
    assert.match(
      skill.body,
      new RegExp(`"${capability}":`),
      `${directory}/SKILL.md has no config example for the ${capability} capability`,
    );
  }
});

test('the sweep is named by the runbooks that depend on it, so a reader cannot miss the step', () => {
  for (const directory of ['pipeline', 'pipeline-ontology', 'assurance']) {
    const skill = readSkill(directory);
    assert.match(skill.body, /slopbuster sweep/, `${directory} never tells the agent to sweep the tree`);
  }
});

test('a bug class has a runbook, because an instance is not the deliverable', () => {
  const directory = 'pipeline-bugclass';
  assert.ok(DIRECTORIES.includes(directory), 'a finding is a class, and the method needs a runbook');
  const skill = readSkill(directory);
  assert.match(skill.body, /## Done means/, 'pipeline-bugclass never says what finished looks like');
  assert.match(skill.body, /## Boundary/, 'pipeline-bugclass never says what it does not prove');
  assert.match(skill.body, /fixture/, 'pipeline-bugclass never says the rule lands with a fixture');
  assert.match(
    readSkill('pipeline').body,
    /pipeline-bugclass/,
    'the pipeline dispatcher never routes to the class runbook',
  );
});

test('the snippet an adopting project installs carries both new rules', () => {
  const scaffold = readFileSync(new URL('../src/cli/scaffold.ts', import.meta.url), 'utf8');
  assert.match(scaffold, /slopbuster sweep/, 'the installed AGENTS snippet never mentions the sweep');
  assert.match(scaffold, /A finding is a class/, 'the installed AGENTS snippet never mentions the class hunt');
});
