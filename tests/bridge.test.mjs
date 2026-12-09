import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bridge = fileURLToPath(new URL('../photoshop-layer-split/scripts/bridge.mjs', import.meta.url));

function run(args, input) {
  const result = spawnSync(process.execPath, [bridge, ...args], { encoding: 'utf8', input, timeout: 5000 });
  if (result.error) throw result.error;
  return result;
}

test('config points a stdio client at the bundled bridge', () => {
  const result = run(['config']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).mcpServers['photoshop-layer-split'], {
    command: process.execPath,
    args: [bridge, 'serve'],
  });
});

test('stdio keeps the existing tools and rejects a missing script before opening Photoshop', () => {
  const requests = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { id: 2, method: 'tools/list' },
    { id: 3, method: 'tools/call', params: { name: 'run_jsx', arguments: {} } },
  ];
  const input = requests.map(request => JSON.stringify({ jsonrpc: '2.0', ...request })).join('\n') + '\n';
  const result = run(['serve'], input);
  assert.equal(result.status, 0, result.stderr);
  const [initialize, list, call] = result.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(initialize.result.protocolVersion, '2025-06-18');
  assert.deepEqual(list.result.tools.map(tool => tool.name), ['status', 'run_jsx']);
  assert.equal(call.result.isError, true);
  assert.match(call.result.content[0].text, /trusted local/);
});

test('run rejects a directory with a JSX extension', () => {
  const temp = mkdtempSync(join(tmpdir(), 'photoshop-layer-split-'));
  try {
    const directory = join(temp, 'directory.jsx');
    mkdirSync(directory);
    const result = run(['run', directory]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /regular local/);
  } finally {
    rmSync(temp, { recursive: true });
  }
});

test('doctor rejects unrecognized modes or options', () => {
  for (const args of [['doctor', 'unknown'], ['doctor', 'full', '--python']]) {
    const result = run(args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Choose basic|Usage/);
  }
});
