#!/usr/bin/env node
import process from 'node:process';
import { serve } from '../src/mcp/server.ts';

process.on('uncaughtException', (error: Error) => {
  process.stderr.write(`slopbuster-mcp: ${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});

process.on('unhandledRejection', (reason: unknown) => {
  process.stderr.write(`slopbuster-mcp: ${reason instanceof Error ? reason.message : String(reason)}\n`);
  process.exitCode = 1;
});

await serve();
