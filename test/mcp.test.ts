import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRepo, removeRepo } from './helpers.ts';
import { handleMessage } from '../src/mcp/protocol.ts';

const SERVER = fileURLToPath(new URL('../bin/slopbuster-mcp.ts', import.meta.url));

interface RpcReply {
  readonly jsonrpc: string;
  readonly id: string | number | null;
  readonly result?: Record<string, unknown>;
  readonly error?: { readonly code: number; readonly message: string };
}

function parse(raw: string | null): RpcReply {
  assert.ok(raw !== null, 'expected a reply');
  return JSON.parse(raw) as RpcReply;
}

test('initialize echoes a supported protocol version and advertises tools', async () => {
  const reply = parse(
    await handleMessage(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
    ),
  );
  assert.equal(reply.result?.protocolVersion, '2024-11-05');
  const capabilities = reply.result?.capabilities as { tools?: unknown } | undefined;
  assert.ok(capabilities?.tools !== undefined);
});

test('an unknown protocol version falls back to the newest one', async () => {
  const reply = parse(
    await handleMessage(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } })),
  );
  assert.equal(reply.result?.protocolVersion, '2025-06-18');
});

test('a notification gets no reply', async () => {
  const reply = await handleMessage(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  assert.equal(reply, null);
});

test('malformed json is a parse error, not a crash', async () => {
  const reply = parse(await handleMessage('{not json'));
  assert.equal(reply.error?.code, -32700);
  assert.equal(reply.id, null);
});

test('an unknown method is a method error', async () => {
  const reply = parse(await handleMessage(JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'resources/list' })));
  assert.equal(reply.error?.code, -32601);
});

test('tools/list describes every tool with an input schema', async () => {
  const reply = parse(await handleMessage(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })));
  const tools = reply.result?.tools as readonly { name: string; inputSchema: unknown }[];
  assert.ok(tools.length >= 5);
  for (const tool of tools) {
    assert.equal(typeof tool.name, 'string');
    assert.equal(typeof tool.inputSchema, 'object');
  }
  const names = tools.map((tool) => tool.name);
  assert.ok(names.includes('slop_check'));
  assert.ok(names.includes('slop_explain'));
});

test('calling an unknown tool is an invalid-params error', async () => {
  const reply = parse(
    await handleMessage(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'slop_nope' } })),
  );
  assert.equal(reply.error?.code, -32602);
});

test('explain answers with the rule text and rejects a rule that does not exist', async () => {
  const found = parse(
    await handleMessage(
      JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'slop_explain', arguments: { rule: 'SB101' } } }),
    ),
  );
  const content = found.result?.content as readonly { text: string }[];
  assert.match(content[0]?.text ?? '', /SB101/);
  assert.match(content[0]?.text ?? '', /how to fix it/);

  const missing = parse(
    await handleMessage(
      JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'slop_explain', arguments: { rule: 'SB999' } } }),
    ),
  );
  const text = (missing.result?.content as readonly { text: string }[])[0]?.text ?? '';
  assert.match(text, /no rule SB999/);
});

test('pipeline lists every capability and the state of a declared one', async () => {
  const root = createRepo({
    'slopbuster.config.json': JSON.stringify({
      version: 1,
      minScore: 90,
      pipeline: { required: ['tooling'], tooling: { evidence: ['tsconfig.json'] } },
    }),
    'tsconfig.json': '{}\n',
    'src/a.ts': 'export const a = 1;\n',
  });
  try {
    const reply = parse(
      await handleMessage(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 6,
          method: 'tools/call',
          params: { name: 'slop_pipeline', arguments: { path: root } },
        }),
      ),
    );
    const text = (reply.result?.content as readonly { text: string }[])[0]?.text ?? '';
    assert.match(text, /tooling\s+scaffolded/);
    assert.match(text, /contract\s+missing/);
    assert.match(text, /inventory\s+missing/);
    assert.match(text, /fail: the tooling capability/);
    assert.match(text, /pass runChecks to run them/);
  } finally {
    removeRepo(root);
  }
});

test('the server answers over stdio without writing anything but json to stdout', async () => {
  const root = createRepo({ 'src/a.ts': '// ... existing code ...\nexport const a = 1;\n' });
  try {
    const child = spawn(process.execPath, [SERVER], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
    const lines: string[] = [];
    let buffered = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffered += chunk;
      const parts = buffered.split('\n');
      buffered = parts.pop() ?? '';
      lines.push(...parts.filter((line) => line.trim() !== ''));
    });
    const send = (message: unknown): void => {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    };
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'slop_score', arguments: {} } });
    const deadline = Date.now() + 120_000;
    while (lines.length < 2 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    child.stdin.end();
    child.kill();
    await new Promise<void>((resolve) => {
      child.once('exit', () => resolve());
      setTimeout(() => resolve(), 5_000);
    });
    assert.equal(lines.length, 2);
    const replies = lines.map((line) => JSON.parse(line) as RpcReply);
    assert.equal(replies[0]?.result?.protocolVersion, '2025-06-18');
    const scoreText = (replies[1]?.result?.content as readonly { text: string }[])[0]?.text ?? '';
    assert.match(scoreText, /score \d+\.\d+ \/ 100/);
    assert.match(scoreText, /verdict fail/);
  } finally {
    removeRepo(root);
  }
});
