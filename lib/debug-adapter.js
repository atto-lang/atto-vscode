'use strict';

const ATTO_DAP_TYPE = 'atto';
const DEFAULT_DEBUGGER_COMMAND = 'atto-debug';
const MAX_COMMAND_LEN = 4096;
const MAX_PATH_LEN = 4096;
const MAX_ID_LEN = 128;

const ATTO_SEMANTIC_REQUESTS = Object.freeze({
  inspectAllocation: 'atto/inspectAllocation',
  inspectOwnership: 'atto/inspectOwnership',
  inspectActorHeap: 'atto/inspectActorHeap',
  inspectTenantVm: 'atto/inspectTenantVm',
  explainMutationRejection: 'atto/explainMutationRejection'
});

const ALLOWED_SEMANTIC_COMMANDS = new Set(Object.values(ATTO_SEMANTIC_REQUESTS));
const IDENTIFIER_RE = /^[A-Za-z0-9._:-]+$/;

function assertBoundedString(value, fieldName, maxLen) {
  if (typeof value !== 'string') {
    throw new TypeError(`${fieldName} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen || trimmed.includes('\0')) {
    throw new TypeError(`${fieldName} must be a non-empty string up to ${maxLen} chars without NUL bytes`);
  }
  return trimmed;
}

function assertIdentifier(value, fieldName) {
  const trimmed = assertBoundedString(value, fieldName, MAX_ID_LEN);
  if (!IDENTIFIER_RE.test(trimmed)) {
    throw new TypeError(`${fieldName} contains unsupported characters`);
  }
  return trimmed;
}

/**
 * Normalize and validate an `atto` DAP attach configuration.
 * Fails closed: readOnly defaults to true unless explicitly set to false.
 */
function normalizeAttachConfig(rawConfig) {
  const config = rawConfig && typeof rawConfig === 'object' && !Array.isArray(rawConfig)
    ? rawConfig
    : {};

  const type = config.type === undefined ? ATTO_DAP_TYPE : config.type;
  if (type !== ATTO_DAP_TYPE) {
    throw new TypeError(`Unsupported debug type: ${String(type)}`);
  }

  const request = config.request === undefined ? 'attach' : config.request;
  if (request !== 'attach') {
    throw new TypeError(`AttoLang semantic debugger only supports "attach" sessions, got "${String(request)}"`);
  }

  const readOnly = config.readOnly === undefined ? true : config.readOnly;
  if (typeof readOnly !== 'boolean') {
    throw new TypeError('readOnly must be a boolean');
  }

  const normalized = {
    type: ATTO_DAP_TYPE,
    request: 'attach',
    name: typeof config.name === 'string' && config.name.trim().length > 0
      ? config.name.trim()
      : 'Attach to AttoLang Runtime (Read-Only)',
    readOnly
  };

  if (config.tenantVmId !== undefined && config.tenantVmId !== '') {
    normalized.tenantVmId = assertIdentifier(config.tenantVmId, 'tenantVmId');
  }

  if (config.sidecarPath !== undefined && config.sidecarPath !== '') {
    normalized.sidecarPath = assertBoundedString(config.sidecarPath, 'sidecarPath', MAX_PATH_LEN);
  }

  if (config.debuggerCommand !== undefined && config.debuggerCommand !== '') {
    normalized.debuggerCommand = assertBoundedString(config.debuggerCommand, 'debuggerCommand', MAX_COMMAND_LEN);
  }

  return normalized;
}

/**
 * Build the executable command and arguments to launch `atto-debug dap`.
 */
function buildDebugAdapterCommand(rawConfig, defaultCommand = DEFAULT_DEBUGGER_COMMAND) {
  const normalized = normalizeAttachConfig(rawConfig);
  const chosenCommand = normalized.debuggerCommand !== undefined
    ? normalized.debuggerCommand
    : assertBoundedString(defaultCommand, 'defaultCommand', MAX_COMMAND_LEN);

  return {
    command: chosenCommand,
    args: ['dap'],
    config: normalized
  };
}

/**
 * Build a validated custom semantic DAP request (`atto/*`) for the AttoLang debugger.
 */
function buildSemanticRequest(command, rawArgs) {
  if (typeof command !== 'string' || !ALLOWED_SEMANTIC_COMMANDS.has(command)) {
    throw new TypeError(`Unsupported AttoLang semantic DAP request: ${String(command)}`);
  }
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
    throw new TypeError(`${command} requires an arguments object`);
  }

  const args = {};
  switch (command) {
    case ATTO_SEMANTIC_REQUESTS.inspectAllocation:
      args.allocationId = assertIdentifier(rawArgs.allocationId, 'allocationId');
      break;
    case ATTO_SEMANTIC_REQUESTS.inspectOwnership:
      if (rawArgs.allocationId !== undefined) {
        args.allocationId = assertIdentifier(rawArgs.allocationId, 'allocationId');
      } else if (rawArgs.symbol !== undefined) {
        args.symbol = assertBoundedString(rawArgs.symbol, 'symbol', MAX_ID_LEN);
      } else {
        throw new TypeError('atto/inspectOwnership requires allocationId or symbol');
      }
      break;
    case ATTO_SEMANTIC_REQUESTS.inspectActorHeap:
      args.actorId = assertIdentifier(rawArgs.actorId, 'actorId');
      break;
    case ATTO_SEMANTIC_REQUESTS.inspectTenantVm:
      args.tenantVmId = assertIdentifier(rawArgs.tenantVmId, 'tenantVmId');
      break;
    case ATTO_SEMANTIC_REQUESTS.explainMutationRejection:
      args.operation = assertBoundedString(rawArgs.operation, 'operation', MAX_ID_LEN);
      break;
    default:
      throw new TypeError(`Unsupported AttoLang semantic DAP request: ${command}`);
  }

  if (rawArgs.tenantVmId !== undefined && command !== ATTO_SEMANTIC_REQUESTS.inspectTenantVm) {
    args.tenantVmId = assertIdentifier(rawArgs.tenantVmId, 'tenantVmId');
  }

  return {
    command,
    arguments: args
  };
}

module.exports = {
  ATTO_DAP_TYPE,
  ATTO_SEMANTIC_REQUESTS,
  DEFAULT_DEBUGGER_COMMAND,
  normalizeAttachConfig,
  buildDebugAdapterCommand,
  buildSemanticRequest
};
