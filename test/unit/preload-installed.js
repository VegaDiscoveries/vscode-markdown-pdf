'use strict';
// Loaded with `node -r` to make a CLI run look like one from the installed package.
const Module = require('module');

// .vscodeignore keeps the native canvas package out of the .vsix
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request) {
  if (request.startsWith('@napi-rs/canvas')) throw new Error("Cannot find module '" + request + "'");
  return resolve.apply(this, arguments);
};

// stands for any library that writes to the console while the CLI is working
if (process.env.MDPDF_TEST_NOISE) setImmediate(() => console.log('library noise'));
