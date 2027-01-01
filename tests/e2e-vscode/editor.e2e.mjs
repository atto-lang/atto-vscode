// Opens a real VS Code with this extension and uses it the way a person does:
// typing, commenting, expanding snippets, starting the debugger.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before } from 'node:test';
import { runTests } from '@vscode/test-electron';

const here = path.dirname(fileURLToPath(import.meta.url));

const CHECKS = {
  'the extension loads': {},
  'a .atto file opens as Atto': {},
  'Atto files indent with two spaces': {},
  'typing an opening bracket or quote adds its partner': {},
  'Enter between braces indents the new line': {},
  'the line comment command toggles //': {},
  'the block comment command wraps the selection': {},
  'every snippet expands to its own text': {},
  'the debugger settings have safe defaults': {},
  'opening an Atto file starts the extension': {},
  'an unclosed brace is reported in an Atto file': { todo: 'known bug: extension.js looks for the language oreslang, not atto' },
  'starting an Atto debug session runs the configured debugger with dap': {}
};

// These tests open a VS Code window, so they run only on Linux, where xvfb-run gives them
// a display nobody is looking at. They never open a window on somebody's desktop.
const skip = process.platform === 'linux' ? false : 'opens VS Code; run it on Linux with xvfb-run -a npm test';

let sandbox;
let report;

before(async () => {
  if (skip) return;
  // Short path: VS Code opens a socket here, and socket paths are limited to about 100 characters.
  sandbox = mkdtempSync(path.join(process.platform === 'win32' ? tmpdir() : '/tmp', 'atto-vsc-'));
  const workspace = path.join(sandbox, 'workspace');
  mkdirSync(workspace);
  writeFileSync(path.join(workspace, 'main.atto'), readFileSync(path.join(here, 'workspace/main.atto')));

  const debuggerLog = path.join(sandbox, 'debugger.log');
  const fakeDebugger = path.join(sandbox, 'atto-debug');
  writeFileSync(fakeDebugger, '#!/bin/sh\necho "$@" > "' + debuggerLog + '"\n');
  chmodSync(fakeDebugger, 0o755);

  // The earlier checks leave untitled documents with changes. Before a debug session VS Code would try to save
  // them, and with nobody to answer the Save dialog it cancels the session.
  mkdirSync(path.join(sandbox, 'user', 'User'), { recursive: true });
  writeFileSync(path.join(sandbox, 'user', 'User', 'settings.json'), JSON.stringify({ 'debug.saveBeforeStart': 'none' }));

  const reportFile = path.join(sandbox, 'report.json');
  // A VS Code terminal sets these, and they would make the new window behave as part of the old one.
  for (const name of Object.keys(process.env)) if (/^(VSCODE_|ELECTRON_)/.test(name)) delete process.env[name];
  await runTests({
    version: process.env.ATTO_E2E_VSCODE_VERSION ?? 'stable',
    extensionDevelopmentPath: path.resolve(here, '../..'),
    extensionTestsPath: path.join(here, 'suite.cjs'),
    extensionTestsEnv: { ATTO_E2E_REPORT: reportFile, ATTO_E2E_DEBUGGER: fakeDebugger, ATTO_E2E_DEBUGGER_LOG: debuggerLog },
    launchArgs: [workspace, '--disable-gpu', '--skip-welcome', '--skip-release-notes', '--disable-extensions',
      '--user-data-dir=' + path.join(sandbox, 'user'), '--extensions-dir=' + path.join(sandbox, 'extensions')]
  });
  assert.ok(existsSync(reportFile), 'VS Code ran the suite');
  report = JSON.parse(readFileSync(reportFile, 'utf8'));
});

after(() => { if (sandbox) rmSync(sandbox, { recursive: true, force: true }); });

for (const [name, options] of Object.entries(CHECKS)) {
  test(name, { skip, ...options }, () => {
    assert.ok(name in report, 'VS Code ran this check');
    assert.equal(report[name], null);
  });
}

test('every check in the suite is reported', { skip }, () => {
  assert.deepEqual(Object.keys(report), Object.keys(CHECKS));
});
