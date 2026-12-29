'use strict';
const test = require('node:test');
const assert = require('node:assert');
const childProcess = require('child_process');
const path = require('path');
const { convert } = require('../../core/convert');
const { readPdfText, PdfReaderError } = require('../../core/pdfText');
const { defaultOptions } = require('../../core/options');
const { tempDir, modernBrowser, write } = require('./helpers');

/*
 * VS Code's extension host is an Electron utility process, which pdfjs does not treat as
 * Node. A child process is made to look the same, before pdfjs is loaded.
 */
const AS_EXTENSION_HOST = `
  Object.defineProperty(process, 'versions',
    { value: Object.assign({}, process.versions, { electron: process.versions.electron || '1' }) });
  process.type = 'utility';
  require(process.argv[1]).readPdfText(process.argv[2]).then(
    text => process.stdout.write(text),
    error => { process.stderr.write(error.message); process.exitCode = 1; });
`;

test('reads a PDF in the VS Code extension host', async t => {
  const dir = tempDir(t);
  const pdf = await convert({
    file: write(dir, 'doc.md', '# Hostwords\n'), type: 'pdf', options: defaultOptions(), env: {},
    browserPath: modernBrowser()
  });
  const module = path.join(__dirname, '..', '..', 'core', 'pdfText.js');
  const run = childProcess.spawnSync(process.execPath, ['-e', AS_EXTENSION_HOST, module, pdf], { encoding: 'utf-8' });
  assert.strictEqual(run.status, 0, run.stderr);
  assert.match(run.stdout, /Hostwords/);
});

test('a file that is not a PDF is a bad document, not a reader failure', async t => {
  const file = write(tempDir(t), 'bad.pdf', 'not a pdf');
  await assert.rejects(readPdfText(file), e => !(e instanceof PdfReaderError));
});
