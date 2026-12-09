// Local stdio transport. The CLI and MCP use the same Photoshop runner.
import { execFileSync, spawnSync } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const self = fileURLToPath(import.meta.url);
const status = 'app.name + " " + app.version + " | " + (app.documents.length ? app.activeDocument.name : "(no open document)")';

function photoshop(code, timeout = 610000) {
  const options = { encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024 };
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
  if (typeof path !== 'string' || !path.trim()) throw new Error('Provide the path of a trusted local .jsx file.');
  const file = realpathSync(resolve(path));
  if (!/\.jsx$/i.test(file) || !statSync(file).isFile()) throw new Error('Expected a regular local .jsx file');
  return photoshop('$.evalFile(File(' + JSON.stringify(file) + '))');
}


const pythonProbe = `
import importlib.util
import json
import sys

def available(name):
    return importlib.util.find_spec(name) is not None

result = {
    "supported": sys.version_info[:2] in ((3, 11), (3, 12)),
    "version": sys.version.split()[0],
    "Pillow": available("PIL"),
    "psd-tools": available("psd_tools"),
}
if sys.argv[1] == "sam2":
    result["sam2"] = available("sam2")
    result["PyMatting"] = available("pymatting")
    try:
        import torch
        result["backends"] = {
            "cpu": True,
            "mps": hasattr(torch.backends, "mps") and torch.backends.mps.is_available(),
            "cuda": torch.cuda.is_available(),
        }
    except Exception:
        result["backends"] = None
print(json.dumps(result))
`;

function readOptions(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];
    if (!['--python', '--checkpoint'].includes(key) || !value || value.startsWith('--')) {
      throw new Error('Usage: bridge.mjs doctor [basic|full|sam2] [--python executable] [--checkpoint file]');
    }
    options[key] = value;
  }
  return options;
}

function checkPhotoshop() {
  try {
    const version = photoshop('app.name + " " + app.version', 12000);
    return { ok: true, version };
  } catch (err) {
    const detail = err.stderr?.trim() || err.code || err.message;
    return {
      ok: false, detail,
      hint: 'Open desktop Photoshop and check Apple Events automation permissions or Windows COM registration.',
    };
  }
}

function checkPython(mode, executable) {
  const result = spawnSync(executable, ['-c', pythonProbe, mode],
    { encoding: 'utf8', timeout: 20000, windowsHide: true });
  if (result.status === 0) {
    const details = JSON.parse(result.stdout);
    const ok = details.supported && details.Pillow && details['psd-tools'] &&
      (mode !== 'sam2' || (details.sam2 && details.backends?.cpu === true));
    return { executable, ok, ...details };
  }
  return { executable, ok: false, detail: result.error?.code || result.stderr?.trim() || 'Python probe failed' };
}

function checkCheckpoint(path) {
  if (!path) return { ok: false, hint: 'Supply the SAM 2.1 tiny checkpoint with --checkpoint.' };
  try {
    const info = statSync(path);
    if (info.isFile() && info.size > 0) return { ok: true, path: resolve(path) };
  } catch (err) {
    return { ok: false, detail: err.code || err.message };
  }
  return { ok: false, hint: 'The checkpoint path must point to a nonempty file.' };
}

function doctor(mode, args) {
  if (!['basic', 'full', 'sam2'].includes(mode)) throw new Error('Choose basic, full, or sam2.');
  const options = readOptions(args);
  const checks = {
    node: { ok: Number(process.versions.node.split('.')[0]) >= 18, version: process.version },
    photoshop: checkPhotoshop(),
  };
  if (mode !== 'basic') {
    const executable = options['--python'] || (process.platform === 'win32' ? 'python' : 'python3');
    checks.python = checkPython(mode, executable);
  }
  if (mode === 'sam2') checks.checkpoint = checkCheckpoint(options['--checkpoint']);
  const ok = Object.values(checks).every(check => check.ok);
  console.log(JSON.stringify({ ok, mode, checks, imageEditing: 'Check availability in the active agent session.' }, null, 2));
  if (!ok) process.exitCode = 1;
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
  else if (cmd === 'doctor') doctor(arg || 'basic', process.argv.slice(4));
  else if (cmd === 'config') {
    console.log(JSON.stringify({
      mcpServers: { 'photoshop-layer-split': { command: process.execPath, args: [self, 'serve'] } },
    }, null, 2));
  }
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
  } else throw new Error('Usage: bridge.mjs status | run <file.jsx> | install [codex executable] | serve | config | doctor [basic|full|sam2]');
} catch (err) { console.error(err.message); process.exitCode = 1; }
