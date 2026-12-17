import process from 'node:process';
import { ConfigError, EXIT, UsageError, exitCodeFor } from '../core/errors.ts';
import {
  runAssurance,
  runBrief,
  runCheck,
  runDoctor,
  runExplain,
  runInit,
  runMergeGate,
  runPipeline,
  runRules,
  runSweep,
  runUpstream,
} from './commands.ts';
import { runSetup } from './setup.ts';
import { HELP, parseArgs } from './parse.ts';
import { toolVersion } from './version.ts';
import '../rules/index.ts';

const COMMANDS: ReadonlySet<string> = new Set([
  'check',
  'score',
  'init',
  'baseline',
  'rules',
  'explain',
  'doctor',
  'brief',
  'upstream',
  'merge-gate',
  'assurance',
  'pipeline',
  'sweep',
  'setup',
  'help',
  'version',
]);

async function dispatch(command: string, options: Parameters<typeof runCheck>[0]): Promise<number> {
  if (command === 'init') return runInit(options);
  if (command === 'rules') return runRules(options);
  if (command === 'explain') return runExplain(options);
  if (command === 'doctor') return runDoctor(options);
  if (command === 'brief') return runBrief(options);
  if (command === 'upstream') return runUpstream(options);
  if (command === 'merge-gate') return runMergeGate(options);
  if (command === 'assurance') return runAssurance(options);
  if (command === 'pipeline') return runPipeline(options);
  if (command === 'sweep') return runSweep(options);
  if (command === 'setup') return runSetup(options);
  if (command === 'baseline') return runCheck(options, true);
  if (command === 'score') return runCheck({ ...options, format: 'json', quiet: true }, false);
  return runCheck(options, false);
}

export async function main(argv: readonly string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT.usage;
  }
  if (parsed.error !== undefined) {
    process.stderr.write(`error: ${parsed.error}\n`);
    return EXIT.usage;
  }
  const options = parsed.options;
  if (options.help || options.command === 'help') {
    process.stdout.write(HELP);
    return EXIT.ok;
  }
  if (options.version || options.command === 'version') {
    process.stdout.write(`${toolVersion()}\n`);
    return EXIT.ok;
  }
  if (!COMMANDS.has(options.command)) {
    process.stderr.write(`error: unknown command ${options.command}\nhint: run \`slopbuster help\`\n`);
    return EXIT.usage;
  }
  try {
    return await dispatch(options.command, options);
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`error: ${error.message}\n`);
      if (error.hint !== '') process.stderr.write(`hint: ${error.hint}\n`);
      return EXIT.usage;
    }
    if (error instanceof ConfigError) {
      process.stderr.write(`error: ${error.message}\n`);
      if (error.hint !== '') process.stderr.write(`hint: ${error.hint}\n`);
      return EXIT.usage;
    }
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    if (options.verbose && error instanceof Error && error.stack !== undefined) {
      process.stderr.write(`${error.stack}\n`);
    }
    return exitCodeFor(error);
  }
}
