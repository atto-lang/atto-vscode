#!/usr/bin/env node
'use strict';
// Stands in for atto-debug: records its arguments, then exits.
require('node:fs').writeFileSync(process.env.ATTO_FAKE_DEBUGGER_LOG, process.argv.slice(2).join(' '));
