'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { convertDocument, stateFile } = require('../../core/session');
const { readPdfText } = require('../../core/pdfText');
const { defaultOptions } = require('../../core/options');
const { tempDir, write } = require('./helpers');

function setup(t, markdown) {
  const dir = tempDir(t);
  return {
    dir,
    request: {
      file: write(dir, 'doc.md', markdown), type: 'pdf', options: defaultOptions(), env: {},
      stateDir: path.join(dir, 'state')
    }
  };
}

test('the state file follows MDPDF_HOME, else the user folder', () => {
  assert.strictEqual(stateFile(path.resolve('x')), path.resolve('x', 'browser-check.json'));
  assert.match(stateFile(), /browser-check\.json$/);
});

test('self-tests, selects a browser and converts', async t => {
  const { request } = setup(t, '# Session words\n\n```mermaid\ngraph TD\n  A[Gammanode] --> B\n```\n');
  const output = await convertDocument(request);
  assert.match(await readPdfText(output), /Gammanode/);
  const state = JSON.parse(fs.readFileSync(stateFile(request.stateDir), 'utf-8'));
  assert.ok(state.selected.version);
});

test('html needs no browser and writes no state', async t => {
  const { request, dir } = setup(t, '# x\n');
  await convertDocument(Object.assign(request, { type: 'html' }));
  assert.ok(!fs.existsSync(path.join(dir, 'state')));
});

test('a broken diagram still fails after the browser is retested', async t => {
  const { request } = setup(t, '```mermaid\nnot a diagram ((\n```\n');
  await assert.rejects(convertDocument(request), /Diagram not rendered/);
});
