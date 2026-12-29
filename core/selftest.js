'use strict';
// Converts a known document with one browser and checks the text of the PDF.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { convert } = require('./convert');
const { readPdfText } = require('./pdfText');
const { defaultOptions } = require('./options');

const FOLDER = path.join(__dirname, '..', 'selftest');

/*
 * Page settings are the defaults, so that a user setting such as pageRanges cannot fail the
 * test. Only the settings that decide whether the browser works are taken from the user.
 */
async function runSelftest(candidate, options, folder) {
  const source = folder || FOLDER;
  const expected = JSON.parse(fs.readFileSync(path.join(source, 'expected.json'), 'utf-8'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mdpdf-selftest-'));
  let version = '';
  try {
    const output = await convert({
      file: path.join(work, 'selftest.md'),
      text: fs.readFileSync(path.join(source, 'selftest.md'), 'utf-8'),
      type: 'pdf',
      options: defaultOptions({ mermaidServer: options.mermaidServer, timeout: options.timeout }),
      env: {},
      browserPath: candidate.path,
      onBrowser: v => { version = v; }
    });
    const text = await readPdfText(output);
    const missing = expected.present.filter(word => !text.includes(word));
    const unexpected = expected.absent.filter(word => text.includes(word));
    if (missing.length) throw new Error('Self-test PDF is missing: ' + missing.join(', '));
    if (unexpected.length) throw new Error('Self-test PDF has unexpected text: ' + unexpected.join(', '));
    return { version };
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

module.exports = { runSelftest };
