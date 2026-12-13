#!/usr/bin/env node

const { main } = require("./src/cli/run.js");

process.exitCode = main(process.argv.slice(2));
