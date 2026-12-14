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
