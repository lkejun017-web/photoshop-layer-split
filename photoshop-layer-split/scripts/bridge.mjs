// Local stdio transport. The CLI and MCP use the same Photoshop runner.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const self = fileURLToPath(import.meta.url);
const status = 'app.name + " " + app.version + " | " + (app.documents.length ? app.activeDocument.name : "(no open document)")';

function photoshop(code) {
  const options = { encoding: 'utf8', timeout: 610000, maxBuffer: 8 * 1024 * 1024 };
  if (process.platform === 'darwin') {
    const script = ['on run argv', 'with timeout of 600 seconds',
      'tell application id "com.adobe.Photoshop" to do javascript (item 1 of argv)',
      'end timeout', 'end run'].join('\n');
    return execFileSync('/usr/bin/osascript', ['-e', script, code], options).trim();
  }
  if (process.platform === 'win32') {
    const script = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=New-Object System.Text.UTF8Encoding; " +
      "$ps=New-Object -ComObject Photoshop.Application; " +
      "$code=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())); " +
      "[Console]::WriteLine($ps.DoJavaScript($code))";
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { ...options, input: Buffer.from(code).toString('base64') }).trim();
  }
  throw new Error('Desktop Photoshop on macOS or Windows is required.');
}

function runFile(path) {
  // Send only the filename across the system bridge, including for large scripts.
  const file = realpathSync(resolve(path));
  if (!/\.jsx$/i.test(file)) throw new Error('Expected a local .jsx file');
  return photoshop('$.evalFile(File(' + JSON.stringify(file) + '))');
}

const definitions = [
  { name: 'status', description: 'Read Photoshop version and active document name.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'run_jsx', description: 'Execute a trusted local Photoshop JSX file. Can edit documents and access local files.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false } },
];
function serve() {
  const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
  const send = data => process.stdout.write(JSON.stringify(data) + '\n');
  createInterface({ input: process.stdin }).on('line', line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON' } }); }
    if (msg.id === undefined) return;
    const reply = { jsonrpc: '2.0', id: msg.id };
    try {
      switch (msg.method) {
        case 'initialize': {
          const requested = msg.params?.protocolVersion;
          reply.result = { protocolVersion: versions.includes(requested) ? requested : versions[0],
            capabilities: { tools: {} }, serverInfo: { name: 'photoshop-layer-split', version: '1.0.0' } };
          break;
        }
        case 'ping': reply.result = {}; break;
        case 'tools/list': reply.result = { tools: definitions }; break;
        case 'tools/call': {
          try {
            let value;
            if (msg.params.name === 'status') value = photoshop(status);
            else if (msg.params.name === 'run_jsx') value = runFile(msg.params.arguments.path);
            else throw new Error('Unknown tool');
            reply.result = { content: [{ type: 'text', text: value }] };
          } catch (err) { reply.result = { isError: true, content: [{ type: 'text', text: err.message }] }; }
          break;
        }
        default: reply.error = { code: -32601, message: 'Unknown method' };
      }
    } catch (err) { reply.error = { code: -32603, message: err.message }; }
    send(reply);
  });
}

try {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'serve') serve();
  else if (cmd === 'status') console.log(photoshop(status));
  else if (cmd === 'run') console.log(runFile(arg));
  else if (cmd === 'install') {
    const cli = arg || 'codex';
    // Call after the skill has been installed at its permanent location.
    const name = 'photoshop-layer-split';
    const list = JSON.parse(execFileSync(cli, ['mcp', 'list', '--json'], { encoding: 'utf8' }));
    const existing = list.find(entry => entry.name === name);
    if (existing) {
      if (!existing.enabled || existing.transport?.command !== process.execPath ||
          JSON.stringify(existing.transport?.args) !== JSON.stringify([self, 'serve'])) {
        throw new Error('Existing MCP entry differs. Inspect it with codex mcp get photoshop-layer-split.');
      }
      console.log('Already registered.');
    } else {
      execFileSync(cli, ['mcp', 'add', name, '--', process.execPath, self, 'serve'], { stdio: 'inherit' });
    }
  } else throw new Error('Usage: bridge.mjs status | run <file.jsx> | install [codex executable] | serve');
} catch (err) { console.error(err.message); process.exitCode = 1; }
