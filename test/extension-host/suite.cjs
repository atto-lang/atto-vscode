'use strict';
// Runs inside a real VS Code, once in a trusted and once in an untrusted workspace.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');
const { setTimeout: sleep } = require('node:timers/promises');

async function until(predicate, label, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await sleep(80);
  }
  throw new Error('Timed out waiting for: ' + label);
}

async function run() {
  const trusted = process.env.ATTO_TEST_MODE !== 'untrusted';
  assert.equal(vscode.workspace.isTrusted, trusted, 'workspace trust must match this run');

  const extension = vscode.extensions.all.find(item => item.packageJSON.name === 'atto-vscode');
  assert.ok(extension, 'the extension must be enabled');

  const file = path.join(__dirname, 'workspace', 'hello.atto');
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  await vscode.window.showTextDocument(document, { preview: false });
  assert.equal(document.languageId, 'atto');
  assert.equal(document.getText(), fs.readFileSync(file, 'utf8'));
  await until(() => extension.isActive, 'opening an .atto file to start the extension');

  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'atto-debugger-')), 'arguments');
  process.env.ATTO_FAKE_DEBUGGER_LOG = log;
  // The stand-in exits at once, so VS Code reports a failed session. Only the launch matters.
  void vscode.debug.startDebugging(undefined, {
    type: 'atto', request: 'attach', name: 'host test',
    debuggerCommand: path.join(__dirname, 'fake-debugger.cjs')
  }).then(undefined, () => undefined);
  if (trusted) {
    await until(() => fs.existsSync(log) && fs.readFileSync(log, 'utf8') === 'dap', 'the debugger to start');
  } else {
    await sleep(3000);
    assert.equal(fs.existsSync(log), false, 'an untrusted workspace must not start the debugger');
  }
  console.log('PASS VS Code extension host, ' + (trusted ? 'trusted' : 'untrusted') + ' workspace');
}

module.exports = { run };
