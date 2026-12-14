import type { GateResult } from '../core/types.ts';

export interface Painter {
  readonly enabled: boolean;
  readonly red: (text: string) => string;
  readonly green: (text: string) => string;
  readonly yellow: (text: string) => string;
  readonly cyan: (text: string) => string;
  readonly dim: (text: string) => string;
  readonly bold: (text: string) => string;
}

const CODES = {
  red: '\u001B[31m',
  green: '\u001B[32m',
  yellow: '\u001B[33m',
  cyan: '\u001B[36m',
  dim: '\u001B[2m',
  bold: '\u001B[1m',
  reset: '\u001B[0m',
} as const;

export function painter(enabled: boolean): Painter {
  const wrap = (code: string) => (text: string) => (enabled ? `${code}${text}${CODES.reset}` : text);
  return {
    enabled,
    red: wrap(CODES.red),
    green: wrap(CODES.green),
    yellow: wrap(CODES.yellow),
    cyan: wrap(CODES.cyan),
    dim: wrap(CODES.dim),
    bold: wrap(CODES.bold),
  };
}

export function gateStatusLabel(gate: GateResult): string {
  if (gate.status === 'pass') return 'pass';
  if (gate.status === 'fail') return 'FAIL';
  if (gate.status === 'warn') return 'warn';
  if (gate.status === 'skip') return 'skip';
  return 'ERROR';
}
