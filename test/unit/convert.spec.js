'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { convert, resolveOutputPath, DiagramError, ScriptUnavailableError, BrowserError } = require('../../core/convert');
const { readPdfText } = require('../../core/pdfText');
const { defaultOptions } = require('../../core/options');
const { tempDir, modernBrowser, write } = require('./helpers');

const DIAGRAM = '# Heading\n\nPlain words here.\n\n```mermaid\ngraph TD\n  A[Alphanode] --> B[Betanode]\n```\n';

function run(t, markdown, extra) {
  const dir = tempDir(t);
  const file = write(dir, 'doc.md', markdown);
  return {
    dir,
    promise: convert(Object.assign(
      { file, type: 'pdf', options: defaultOptions(), env: {}, browserPath: modernBrowser() }, extra))
  };
}

test('output goes next to the source when no directory is configured', () => {
  const file = path.resolve('a', 'doc.md');
  assert.strictEqual(resolveOutputPath(file, 'pdf', {}), path.resolve('a', 'doc.pdf'));
});

test('only the extension is replaced, not an earlier ".md" in the name', () => {
  const file = path.resolve('a', 'x.md.notes.md');
  assert.strictEqual(resolveOutputPath(file, 'pdf', {}), path.resolve('a', 'x.md.notes.pdf'));
});

test('relative output directory follows the file or the workspace', t => {
  const root = tempDir(t);
  const file = write(root, 'sub/doc.md', '');
  const env = { outputDirectory: 'out', workspaceRoot: root };
  assert.strictEqual(resolveOutputPath(file, 'pdf', env, true), path.join(root, 'sub', 'out', 'doc.pdf'));
  assert.strictEqual(resolveOutputPath(file, 'pdf', env, false), path.join(root, 'out', 'doc.pdf'));
});

test('a missing absolute output directory is an error', t => {
  const root = tempDir(t);
  assert.throws(
    () => resolveOutputPath(path.join(root, 'doc.md'), 'pdf', { outputDirectory: path.join(root, 'nope') }),
    /does not exist/);
});

test('produces a PDF containing the text and diagram labels, and no temporary file', async t => {
  const { dir, promise } = run(t, DIAGRAM);
  const output = await promise;
  const text = await readPdfText(output);
  for (const word of ['Plain words here', 'Alphanode', 'Betanode']) assert.ok(text.includes(word), word);
  assert.ok(!text.includes('graph TD'), 'mermaid source must not be printed');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['doc.md', 'doc.pdf']);
});

test('a diagram that does not render fails and leaves no PDF', async t => {
  const { dir, promise } = run(t, '```mermaid\nnot a diagram ((\n```\n');
  await assert.rejects(promise, DiagramError);
  assert.deepStrictEqual(fs.readdirSync(dir), ['doc.md']);
});

test('an unreachable mermaid script is reported as such', async t => {
  const options = defaultOptions({ mermaidServer: 'http://127.0.0.1:1/mermaid.js' });
  await assert.rejects(run(t, DIAGRAM, { options }).promise, ScriptUnavailableError);
});

test('a document without diagrams converts when the mermaid script is unreachable', async t => {
  const options = defaultOptions({ mermaidServer: 'http://127.0.0.1:1/mermaid.js' });
  assert.ok(fs.existsSync(await run(t, '# Only text\n', { options }).promise));
});

test('a browser that cannot start is a BrowserError', async t => {
  await assert.rejects(run(t, '# x\n', { browserPath: path.resolve('no-such-browser') }).promise, BrowserError);
});
