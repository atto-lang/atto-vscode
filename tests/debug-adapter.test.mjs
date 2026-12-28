// Authority: no dedicated DAP/debug contract exists in atto-spec, atto-platform-conformance
// or atto-common-source (nearest: atto-spec/conformance/runtime-suspension-reasons-v1.json);
// this test pins the extension's own lib/debug-adapter.js contract against package.json.
// Semantic DAP wiring is PROPOSAL-stage until an anchor lands in the reference repos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const {
  ATTO_DAP_TYPE,
  ATTO_SEMANTIC_REQUESTS,
  DEFAULT_DEBUGGER_COMMAND,
  normalizeAttachConfig,
  buildDebugAdapterCommand,
  buildSemanticRequest
} = require('../lib/debug-adapter');

test('package.json contributes the atto semantic debugger with read-only default', () => {
  const pkgPath = path.resolve(__dirname, '..', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

  assert.ok(Array.isArray(pkg.contributes.debuggers));
  const attoDebugger = pkg.contributes.debuggers.find(item => item.type === ATTO_DAP_TYPE);
  assert.ok(attoDebugger, 'expected contributes.debuggers entry with type "atto"');
  assert.deepEqual(attoDebugger.languages, ['atto']);
  assert.equal(attoDebugger.configurationAttributes.attach.properties.readOnly.default, true);
  assert.equal(attoDebugger.initialConfigurations[0].readOnly, true);
  assert.equal(pkg.contributes.configuration.properties['atto.debugger.command'].default, DEFAULT_DEBUGGER_COMMAND);
});

test('buildDebugAdapterCommand defaults to atto-debug dap with readOnly=true', () => {
  const spec = buildDebugAdapterCommand({});
  assert.equal(spec.command, 'atto-debug');
  assert.deepEqual(spec.args, ['dap']);
  assert.equal(spec.config.type, 'atto');
  assert.equal(spec.config.request, 'attach');
  assert.equal(spec.config.readOnly, true);
});

test('buildDebugAdapterCommand honors custom command, tenantVmId, and sidecarPath', () => {
  const spec = buildDebugAdapterCommand({
    type: 'atto',
    request: 'attach',
    debuggerCommand: '/usr/local/bin/atto-debug',
    tenantVmId: 'tenant-alpha:01',
    sidecarPath: '/workspace/out.atto.debug.json',
    readOnly: false
  });
  assert.equal(spec.command, '/usr/local/bin/atto-debug');
  assert.deepEqual(spec.args, ['dap']);
  assert.equal(spec.config.tenantVmId, 'tenant-alpha:01');
  assert.equal(spec.config.sidecarPath, '/workspace/out.atto.debug.json');
  assert.equal(spec.config.readOnly, false);
});

test('normalizeAttachConfig fails closed on invalid request, NUL bytes, or bad tenantVmId', () => {
  assert.throws(() => normalizeAttachConfig({ request: 'launch' }), /only supports "attach"/);
  assert.throws(() => normalizeAttachConfig({ readOnly: 'yes' }), /readOnly must be a boolean/);
  assert.throws(() => normalizeAttachConfig({ tenantVmId: 'tenant with spaces' }), /unsupported characters/);
  assert.throws(() => normalizeAttachConfig({ sidecarPath: '/tmp/bad\0path' }), /without NUL bytes/);
  assert.throws(() => buildDebugAdapterCommand({}, '   '), /non-empty string/);
});

test('buildSemanticRequest builds all five canonical atto/* semantic requests', () => {
  assert.deepEqual(
    buildSemanticRequest(ATTO_SEMANTIC_REQUESTS.inspectAllocation, {
      allocationId: 'alloc-42',
      tenantVmId: 'tenant-1'
    }),
    {
      command: 'atto/inspectAllocation',
      arguments: { allocationId: 'alloc-42', tenantVmId: 'tenant-1' }
    }
  );

  assert.deepEqual(
    buildSemanticRequest(ATTO_SEMANTIC_REQUESTS.inspectOwnership, { symbol: 'ledger_buf' }),
    {
      command: 'atto/inspectOwnership',
      arguments: { symbol: 'ledger_buf' }
    }
  );

  assert.deepEqual(
    buildSemanticRequest(ATTO_SEMANTIC_REQUESTS.inspectActorHeap, { actorId: 'actor-7' }),
    {
      command: 'atto/inspectActorHeap',
      arguments: { actorId: 'actor-7' }
    }
  );

  assert.deepEqual(
    buildSemanticRequest(ATTO_SEMANTIC_REQUESTS.inspectTenantVm, { tenantVmId: 'tenant-1' }),
    {
      command: 'atto/inspectTenantVm',
      arguments: { tenantVmId: 'tenant-1' }
    }
  );

  assert.deepEqual(
    buildSemanticRequest(ATTO_SEMANTIC_REQUESTS.explainMutationRejection, { operation: 'write_field' }),
    {
      command: 'atto/explainMutationRejection',
      arguments: { operation: 'write_field' }
    }
  );
});

test('buildSemanticRequest fails closed on unknown commands or missing arguments', () => {
  assert.throws(() => buildSemanticRequest('atto/writeRawMemory', { addr: '0x0' }), /Unsupported AttoLang semantic DAP request/);
  assert.throws(() => buildSemanticRequest(ATTO_SEMANTIC_REQUESTS.inspectAllocation, {}), /allocationId must be a string/);
  assert.throws(() => buildSemanticRequest(ATTO_SEMANTIC_REQUESTS.inspectOwnership, {}), /requires allocationId or symbol/);
  assert.throws(() => buildSemanticRequest(ATTO_SEMANTIC_REQUESTS.inspectTenantVm, null), /requires an arguments object/);
});
