#!/usr/bin/env node
"use strict";

process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/patchright-cli/.playwright';
if (!process.env.PLAYWRIGHT_MCP_BROWSER && !process.env.PLAYWRIGHT_MCP_CONFIG)
  process.env.PLAYWRIGHT_MCP_BROWSER = 'chrome';

const pkg = require('patchright/package.json');
const { program } = require('./tools/cli-client/program');

program({ embedderVersion: pkg.version }).catch(error => {
  console.error(error?.stack || String(error));
  process.exit(1);
});
