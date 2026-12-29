'use strict';
// A command at a path without a version number, pointing at the installed extension's CLI.
const fs = require('fs');
const path = require('path');

function writeIfChanged(file, content) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf-8') === content) return;
  fs.writeFileSync(file, content, { encoding: 'utf-8', mode: 0o755 });
}

function writeLauncher(extensionDir, directory) {
  const cli = path.join(extensionDir, 'cli.js');
  fs.mkdirSync(directory, { recursive: true });
  if (process.platform === 'win32') {
    writeIfChanged(path.join(directory, 'mdpdf.cmd'),
      '@echo off\r\nnode "' + cli.replace(/%/g, '%%') + '" %*\r\n');
  } else {
    writeIfChanged(path.join(directory, 'mdpdf'),
      "#!/bin/sh\nexec node '" + cli.replace(/'/g, "'\\''") + "' \"$@\"\n");
  }
}

module.exports = { writeLauncher };
