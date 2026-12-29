'use strict';
// The self-test itself is injected, so these cover the selection and state rules.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { selectBrowser, invalidate, NoUsableBrowserError, candidates } = require('../../core/browser');
const { ScriptUnavailableError } = require('../../core/convert');
const { PdfReaderError } = require('../../core/pdfText');
const { tempDir, write } = require('./helpers');

const DAY = 24 * 60 * 60 * 1000;

function setup(t, outcomes) {
  const dir = tempDir(t);
  const list = Object.keys(outcomes).map(name => ({ name, path: write(dir, name, 'exe') }));
  const tried = [];
  const s = {
    dir, list, tried, outcomes,
    statePath: path.join(dir, 'state', 'browser-check.json'),
    now: Date.parse('2026-12-29T12:00:00Z'),
    extra: {},
    select() {
      return selectBrowser(Object.assign({
        statePath: s.statePath,
        candidates: s.list,
        context: { extensionVersion: '1', mermaidServer: 'm' },
        now: () => s.now,
        selftest: async browser => {
          tried.push(browser.name);
          const outcome = s.outcomes[browser.name];
          if (outcome instanceof Error) throw outcome;
          return { version: browser.name + '/1' };
        }
      }, s.extra));
    },
    state: () => JSON.parse(fs.readFileSync(s.statePath, 'utf-8'))
  };
  return s;
}

test('selects the first browser that passes and records the failures', async t => {
  const s = setup(t, { A: new Error('diagram not rendered'), B: true, C: true });
  assert.strictEqual((await s.select()).name, 'B');
  assert.deepStrictEqual(s.tried, ['A', 'B']);
  const state = s.state();
  assert.strictEqual(state.selected.version, 'B/1');
  assert.strictEqual(state.selected.testedAt, '2026-12-29T12:00:00.000Z');
  assert.strictEqual(state.failed[0].reason, 'diagram not rendered');
  assert.deepStrictEqual(state.settings, { retestDays: 7, retryFailedHours: 24 });
});

test('does not retest a recent pass', async t => {
  const s = setup(t, { A: true });
  await s.select();
  s.now += 6 * DAY;
  await s.select();
  assert.deepStrictEqual(s.tried, ['A']);
});

test('retests after the interval the user set, and keeps that setting', async t => {
  const s = setup(t, { A: true });
  await s.select();
  const state = s.state();
  state.settings.retestDays = 2;
  fs.writeFileSync(s.statePath, JSON.stringify(state));
  s.now += 3 * DAY;
  await s.select();
  assert.deepStrictEqual(s.tried, ['A', 'A']);
  assert.strictEqual(s.state().settings.retestDays, 2);
});

test('retests early when the browser file, extension or mermaid URL changes', async t => {
  const s = setup(t, { A: true });
  await s.select();
  fs.utimesSync(s.list[0].path, new Date(0), new Date(0));
  await s.select();
  s.extra = { context: { extensionVersion: '2', mermaidServer: 'm' } };
  await s.select();
  s.extra = { context: { extensionVersion: '2', mermaidServer: 'n' } };
  await s.select();
  assert.strictEqual(s.tried.length, 4);
});

test('skips a failed browser until the retry period ends', async t => {
  const s = setup(t, { A: new Error('no'), B: true });
  await s.select();
  s.outcomes.A = true;
  s.extra = { force: false };
  s.now += 60 * 60 * 1000;
  invalidate(s.statePath);
  await s.select();
  assert.deepStrictEqual(s.tried, ['A', 'B', 'B']);
  s.now += 2 * DAY;
  invalidate(s.statePath);
  await s.select();
  assert.deepStrictEqual(s.tried, ['A', 'B', 'B', 'A']);
});

test('force retests from the top, including failed browsers', async t => {
  const s = setup(t, { A: new Error('no'), B: true });
  await s.select();
  s.outcomes.A = true;
  s.extra = { force: true };
  assert.strictEqual((await s.select()).name, 'A');
});

test('lists every browser and reason when none passes, without retesting them next time', async t => {
  const s = setup(t, { A: new Error('broken one'), B: new Error('broken two') });
  await assert.rejects(s.select(), e => e instanceof NoUsableBrowserError && /A.*broken one[\s\S]*B.*broken two/.test(e.message));
  await assert.rejects(s.select(), /broken two/);
  assert.deepStrictEqual(s.tried, ['A', 'B']);
});

test('a newly configured browser is tested even though another pass is recent', async t => {
  const s = setup(t, { A: true, B: true });
  await s.select();
  s.list = [Object.assign({ configured: true }, s.list[1]), s.list[0]];
  assert.strictEqual((await s.select()).name, 'B');
});

test('a mermaid download failure records nothing against the browser', async t => {
  const s = setup(t, { A: new ScriptUnavailableError('offline') });
  await assert.rejects(s.select(), ScriptUnavailableError);
  assert.ok(!fs.existsSync(s.statePath));
});

test('a stale pass is used with a warning when mermaid cannot be downloaded', async t => {
  const s = setup(t, { A: true });
  await s.select();
  s.outcomes.A = new ScriptUnavailableError('offline');
  s.now += 30 * DAY;
  const warnings = [];
  s.extra = { warn: m => warnings.push(m) };
  assert.strictEqual((await s.select()).name, 'A');
  assert.strictEqual(warnings.length, 1);
});

test('an unreadable state file is reported, not overwritten', async t => {
  const s = setup(t, { A: true });
  write(path.dirname(s.statePath), 'browser-check.json', '{ broken');
  await assert.rejects(s.select(), /browser-check\.json/);
  assert.strictEqual(fs.readFileSync(s.statePath, 'utf-8'), '{ broken');
});

test('the configured browser is first and a missing one is kept so it is reported', () => {
  const list = candidates({ executablePath: path.resolve('missing-browser') });
  assert.strictEqual(list[0].configured, true);
  assert.strictEqual(list[0].name, 'Configured executablePath');
});

test('a PDF reader failure records nothing against the browser', async t => {
  const s = setup(t, { A: new PdfReaderError('reader broke'), B: true });
  await assert.rejects(s.select(), /reader broke/);
  assert.deepStrictEqual(s.tried, ['A']);
  assert.ok(!fs.existsSync(s.statePath));
});
