import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('Atto indentation defaults match the canonical formatter', () => {
  const defaults = manifest.contributes.configurationDefaults;
  assert.deepEqual(defaults['[atto]'], {
    'editor.insertSpaces': true,
    'editor.tabSize': 2,
    'editor.detectIndentation': false,
  });
  assert.ok(manifest.contributes.languages.some(language => language.id === 'atto' && language.extensions.includes('.atto')));
  assert.ok(!Object.keys(defaults).some(key => key.startsWith('editor.')), 'do not change other languages');
});

test('closing braces and words go back one level; openers go in one level', () => {
  const rules = JSON.parse(readFileSync(new URL('../language-configuration.json', import.meta.url), 'utf8')).indentationRules;
  const increase = new RegExp(rules.increaseIndentPattern), decrease = new RegExp(rules.decreaseIndentPattern);
  for (const line of ['}', '  };', '} else {', '})', 'end', 'fi', 'done', 'else', 'elif x then'])
    assert.ok(decrease.test(line), line);
  for (const line of ['ending = 1;', 'final();', 'x = { a: 1 };', 'done_count = 1;'])
    assert.ok(!decrease.test(line), line);
  for (const line of ['fnc f(): int {', '} else {', 'if x then', 'while x do', 'match x over', 'define actor A as', 'else'])
    assert.ok(increase.test(line), line);
  for (const line of ['x = { a: 1 };', 'return x;', 'end', '}'])
    assert.ok(!increase.test(line), line);
});
