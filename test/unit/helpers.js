'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { candidates } = require('../../core/browser');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdpdf-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

/* An installed Chrome or Edge, current enough to run the default Mermaid build. */
function modernBrowser() {
  const found = candidates({}).find(c => c.name !== 'Bundled Chromium');
  if (!found) throw new Error('These tests need Chrome or Edge installed.');
  return found.path;
}

function write(dir, name, content) {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf-8');
  return file;
}

module.exports = { tempDir, modernBrowser, write };
