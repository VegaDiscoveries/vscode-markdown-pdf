'use strict';
// Golden files were produced by the renderer as it existed inside extension.js (v1.8.5).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { renderHtml } = require('../../core/render');
const { defaultOptions } = require('../../core/options');

const fixtures = path.join(__dirname, 'fixtures');
const md = path.join(fixtures, 'sample.md');
const normalize = s => s.split(fixtures.replace(/\\/g, '/')).join('<FIXTURES>').replace(/\r\n/g, '\n');

for (const type of ['pdf', 'html']) {
  test('renders the same ' + type + ' page as v1.8.5', () => {
    const html = renderHtml({
      file: md, text: fs.readFileSync(md, 'utf-8'), type, options: defaultOptions(), env: {}
    });
    const golden = fs.readFileSync(path.join(__dirname, 'golden', type + '.html'), 'utf-8');
    assert.strictEqual(normalize(html), golden.replace(/\r\n/g, '\n'));
  });
}
