import process from 'node:process';
import { createInterface } from 'node:readline';
import { handleMessage } from './protocol.ts';

export interface ServeOptions {
  readonly input?: NodeJS.ReadableStream | undefined;
  readonly output?: NodeJS.WritableStream | undefined;
}

export async function serve(options: ServeOptions = {}): Promise<void> {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const reader = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY });
  for await (const line of reader) {
    if (line.trim() === '') continue;
    const reply = await handleMessage(line);
    if (reply !== null) output.write(`${reply}\n`);
  }
}
