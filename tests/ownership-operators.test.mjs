import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const grammar = load('../syntaxes/atto.tmLanguage.json');
const snippets = load('../snippets/atto.code-snippets');
const rule = (group, name) => new RegExp(
  grammar.repository[group].patterns.find(p => p.name === name).match, 'u');

test('ownership operations have their own scope at calls', () => {
  const op = rule('operators', 'keyword.operator.ownership.atto');
  for (const verb of ['borrow', 'take', 'copy', 'share']) {
    assert.ok(op.test('use(' + verb + '! obj)'));
    for (const other of [verb + '!=x', 'my' + verb + '! x', '#' + verb + '!'])
      assert.ok(!op.test(other), other);
  }
});

test('parameter snippets distinguish rebinding from mutation', () => {
  const rebind = rule('keywords', 'storage.modifier.parameter.atto');
  assert.ok(rebind.test('fnc f(rebind mut Item x)'));
  for (const other of ['int rebind)', 'rebind(x)', 'obj.rebind', 'rebind: int'])
    assert.ok(!rebind.test(other), other);
  for (const mod of ['mut', 'rebind', 'rebind mut']) {
    const snippet = snippets['Atto ' + mod + ' parameter'];
    assert.equal(snippet.body[0], mod + ' ${1:Item} ${2:value}');
  }
});
