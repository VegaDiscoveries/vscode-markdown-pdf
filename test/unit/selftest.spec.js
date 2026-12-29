'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runSelftest } = require('../../core/selftest');
const { defaultOptions } = require('../../core/options');
const { modernBrowser, tempDir, write } = require('./helpers');

const browser = () => ({ name: 'test', path: modernBrowser() });

test('passes a working browser and reports its version', async () => {
  const result = await runSelftest(browser(), defaultOptions());
  assert.match(result.version, /\d+\./);
});

test('runs with the fixed page settings, not the user page settings', async () => {
  const options = defaultOptions({ pageRanges: '5-6', outputDirectory: 'Z:/nowhere', displayHeaderFooter: false });
  await runSelftest(browser(), options);
});

test('fails when an expected word is missing or a forbidden one is printed', async t => {
  const dir = tempDir(t);
  write(dir, 'selftest.md', 'Visible words\n');
  const expect = words => {
    write(dir, 'expected.json', JSON.stringify(words));
    return runSelftest(browser(), defaultOptions(), dir);
  };
  await assert.rejects(expect({ present: ['Absent'], absent: [] }), /missing.*Absent/);
  await assert.rejects(expect({ present: [], absent: ['Visible'] }), /unexpected.*Visible/);
});

test('leaves nothing behind in the self-test folder', async () => {
  const folder = path.join(__dirname, '..', '..', 'selftest');
  await runSelftest(browser(), defaultOptions());
  assert.deepStrictEqual(fs.readdirSync(folder).sort(), ['expected.json', 'selftest.md']);
});
