'use strict';
// Runs inside VS Code's extension host. Each check runs on its own and its
// outcome goes to ATTO_E2E_REPORT, so editor.e2e.mjs can report them one by one.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

const EXTENSION = 'undefined_publisher.atto-vscode';

async function eventually(read, accept, what) {
  const deadline = Date.now() + 10000;
  for (;;) {
    const value = await read();
    if (accept(value)) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting for ' + what + ', last saw ' + JSON.stringify(value));
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}

async function openAtto(content) {
  const document = await vscode.workspace.openTextDocument({ language: 'atto', content });
  return vscode.window.showTextDocument(document, { preview: false });
}

const type = text => vscode.commands.executeCommand('type', { text });
const text = editor => editor.document.getText().replace(/\r\n/g, '\n');

const checks = {
  'the extension loads': () => {
    assert.ok(vscode.extensions.getExtension(EXTENSION));
  },

  'a .atto file opens as Atto': async () => {
    const file = path.join(vscode.workspace.workspaceFolders[0].uri.fsPath, 'main.atto');
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
    assert.equal(document.languageId, 'atto');
  },

  'Atto files indent with two spaces': async () => {
    const editor = await openAtto('');
    assert.equal(editor.options.insertSpaces, true);
    assert.equal(editor.options.tabSize, 2);
    await vscode.commands.executeCommand('tab');
    assert.equal(text(editor), '  ');
  },

  'typing an opening bracket or quote adds its partner': async () => {
    for (const [open, both] of [['(', '()'], ['{', '{}'], ['[', '[]'], ['"', '""']]) {
      const editor = await openAtto('');
      await type(open);
      assert.equal(text(editor), both);
    }
  },

  'Enter between braces indents the new line': async () => {
    const editor = await openAtto('');
    await type('pub fnc main(): int {');
    await type('\n');
    await type('return 0;');
    assert.equal(text(editor), 'pub fnc main(): int {\n  return 0;\n}');
  },

  'the line comment command toggles //': async () => {
    const editor = await openAtto('return 0;');
    await vscode.commands.executeCommand('editor.action.commentLine');
    assert.equal(text(editor), '// return 0;');
    await vscode.commands.executeCommand('editor.action.commentLine');
    assert.equal(text(editor), 'return 0;');
  },

  'the block comment command wraps the selection': async () => {
    const editor = await openAtto('value');
    editor.selection = new vscode.Selection(0, 0, 0, 5);
    await vscode.commands.executeCommand('editor.action.blockComment');
    assert.equal(text(editor), '/* value */');
  },

  'every snippet expands to its own text': async () => {
    const root = path.resolve(__dirname, '../..');
    const snippets = JSON.parse(fs.readFileSync(path.join(root, 'snippets/atto.code-snippets'), 'utf8'));
    const failures = [];
    for (const [name, snippet] of Object.entries(snippets)) {
      const editor = await openAtto('');
      await vscode.commands.executeCommand('editor.action.insertSnippet', { langId: 'atto', name });
      // ${1:name} becomes name, ${2} and ${0} become nothing.
      const expected = [snippet.body].flat().join('\n').replace(/\$\{\d+(?::([^}]*))?\}/g, (_, value) => value || '');
      if (text(editor).trimEnd() !== expected.trimEnd()) failures.push({ name, expected, actual: text(editor) });
    }
    assert.deepEqual(failures, []);
  },

  'the debugger settings have safe defaults': () => {
    const settings = vscode.workspace.getConfiguration('atto.debugger');
    assert.equal(settings.get('command'), 'atto-debug');
    assert.equal(settings.get('readOnly'), true);
  },

  'opening an Atto file starts the extension': async () => {
    await openAtto('pub fnc main(): int {');
    const extension = vscode.extensions.getExtension(EXTENSION);
    assert.ok(extension.packageJSON.main, 'package.json names no main file, so extension.js never runs');
    await eventually(() => extension.isActive, Boolean, 'the extension to start');
  },

  'an unclosed brace is reported in an Atto file': async () => {
    const { activate } = require('../../extension.js');
    const subscriptions = [];
    activate({ subscriptions });
    try {
      const editor = await openAtto('pub fnc main(): int {');
      await eventually(() => vscode.languages.getDiagnostics(editor.document.uri),
        found => found.length > 0, 'a diagnostic');
    } finally {
      subscriptions.forEach(item => item.dispose());
    }
  },

  'starting an Atto debug session runs the configured debugger with dap': async () => {
    const log = process.env.ATTO_E2E_DEBUGGER_LOG;
    fs.rmSync(log, { force: true });
    void vscode.debug.startDebugging(undefined, {
      type: 'atto', request: 'attach', name: 'e2e', debuggerCommand: process.env.ATTO_E2E_DEBUGGER
    }).then(undefined, () => undefined);
    const seen = await eventually(() => fs.existsSync(log) && fs.readFileSync(log, 'utf8'), Boolean, 'the debugger to start');
    assert.equal(seen.trim(), 'dap');
  }
};

exports.run = async () => {
  const report = {};
  for (const [name, check] of Object.entries(checks)) {
    try { await check(); report[name] = null; } catch (error) { report[name] = String(error && error.message || error); }
  }
  fs.writeFileSync(process.env.ATTO_E2E_REPORT, JSON.stringify(report));
};
