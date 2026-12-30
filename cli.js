#!/usr/bin/env node
'use strict';
// stdout is reserved: a library that logs to the console must not end up among the paths.
console.log = console.info = console.debug = console.error;
// PDF paths go to stdout, everything else to stderr, so a script can consume the output.
const fs = require('fs');
const path = require('path');
const { loadSettings } = require('./core/settings');
const { convertDocument } = require('./core/session');
const { NoUsableBrowserError } = require('./core/browser');

const EXIT = { ok: 0, failed: 1, noBrowser: 2, usage: 3 };
const USAGE = 'Usage: mdpdf <file.md>... [--retest]';

async function main(args) {
  const retest = args.includes('--retest');
  const files = args.filter(a => a !== '--retest');
  if (!files.length || files.some(f => f.startsWith('-') || path.extname(f).toLowerCase() !== '.md')) {
    console.error(USAGE);
    return EXIT.usage;
  }

  let code = EXIT.ok;
  let force = retest;
  for (const name of files) {
    const file = path.resolve(name);
    try {
      if (!fs.existsSync(file)) throw new Error('File not found.');
      const { options, env } = loadSettings(file);
      env.warn = message => console.error('Warning: ' + message);
      const output = await convertDocument({ file, type: 'pdf', options, env, force });
      force = false;
      process.stdout.write(output + '\n');
    } catch (error) {
      console.error(file + ': ' + error.message);
      if (error instanceof NoUsableBrowserError) return EXIT.noBrowser;
      code = EXIT.failed;
    }
  }
  return code;
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; });
