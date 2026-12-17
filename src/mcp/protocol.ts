import { toolVersion } from '../cli/version.ts';
import { TOOL_SPECS, callTool, isKnownTool, toolWebsite } from './tools.ts';

const SUPPORTED_VERSIONS: readonly string[] = ['2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = [
  'Scores a repository from 0 to 100 and fails when the score goes down.',
  'Call slop_score for a fast answer, slop_check after changing code, slop_explain to understand a rule, and slop_assurance before claiming a deep risk was handled.',
  'Call slop_pipeline to see which of the thirteen setup capabilities this repository has proven, which are scaffolded, and which nobody has started.',
  `Project home: ${toolWebsite()}`,
].join(' ');

interface JsonRpcErrorBody {
  readonly code: number;
  readonly message: string;
}

function response(id: string | number | null, result: unknown): string {
  return JSON.stringify({ jsonrpc: '2.0', id, result });
}

function failure(id: string | number | null, code: number, message: string): string {
  const error: JsonRpcErrorBody = { code, message };
  return JSON.stringify({ jsonrpc: '2.0', id, error });
}

function negotiate(requested: unknown): string {
  const latest = SUPPORTED_VERSIONS[0] as string;
  return typeof requested === 'string' && SUPPORTED_VERSIONS.includes(requested) ? requested : latest;
}

interface CallParams {
  readonly name?: unknown;
  readonly arguments?: unknown;
}

async function callToolMessage(id: string | number, params: CallParams | undefined): Promise<string> {
  const name = params?.name;
  if (typeof name !== 'string' || name === '') return failure(id, -32602, 'tools/call needs a tool name');
  if (!isKnownTool(name)) return failure(id, -32602, `unknown tool ${name}`);
  const args = params?.arguments;
  if (args !== undefined && (args === null || typeof args !== 'object' || Array.isArray(args))) {
    return failure(id, -32602, 'tools/call arguments must be an object');
  }
  const outcome = await callTool(name, (args ?? {}) as Record<string, unknown>);
  return response(id, {
    content: [{ type: 'text', text: outcome.text }],
    isError: outcome.isError,
  });
}

export async function handleMessage(raw: string): Promise<string | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return failure(null, -32700, `invalid JSON: ${(error as Error).message}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return failure(null, -32600, 'a message must be a JSON object');
  }
  const message = parsed as Record<string, unknown>;
  const id = typeof message.id === 'string' || typeof message.id === 'number' ? message.id : null;
  const method = message.method;
  if (typeof method !== 'string') {
    if (id === null) return null;
    return failure(id, -32600, 'a request needs a method');
  }
  if (message.id === undefined) return null;
  if (id === null) return failure(null, -32600, 'id must be a string or a number');
  try {
    if (method === 'initialize') {
      const params = message.params as { readonly protocolVersion?: unknown } | undefined;
      return response(id, {
        protocolVersion: negotiate(params?.protocolVersion),
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'slopbuster', version: toolVersion() },
        instructions: INSTRUCTIONS,
      });
    }
    if (method === 'ping') return response(id, {});
    if (method === 'tools/list') return response(id, { tools: TOOL_SPECS });
    if (method === 'tools/call') return await callToolMessage(id, message.params as CallParams | undefined);
    return failure(id, -32601, `unknown method ${method}`);
  } catch (error) {
    return failure(id, -32603, (error as Error).message);
  }
}
