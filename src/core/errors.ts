export class SlopbusterError extends Error {
  readonly code: string;
  readonly hint: string;

  constructor(code: string, message: string, hint = '') {
    super(message);
    this.name = 'SlopbusterError';
    this.code = code;
    this.hint = hint;
  }
}

export class ConfigError extends SlopbusterError {
  constructor(message: string, hint = '') {
    super('config', message, hint);
    this.name = 'ConfigError';
  }
}

export class UsageError extends SlopbusterError {
  constructor(message: string, hint = '') {
    super('usage', message, hint);
    this.name = 'UsageError';
  }
}

export const EXIT = {
  ok: 0,
  gateFailed: 1,
  usage: 2,
  tool: 3,
} as const;

export function exitCodeFor(error: unknown): number {
  if (error instanceof UsageError) return EXIT.usage;
  if (error instanceof SlopbusterError) return EXIT.tool;
  return EXIT.tool;
}
