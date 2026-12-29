'use strict';
// Which browser to print with, and the state file that remembers it.
const fs = require('fs');
const path = require('path');
const { ScriptUnavailableError } = require('./convert');
const { PdfReaderError } = require('./pdfText');

const DEFAULT_SETTINGS = { retestDays: 7, retryFailedHours: 24 };
const HOUR = 60 * 60 * 1000;

class NoUsableBrowserError extends Error {}
NoUsableBrowserError.prototype.name = 'NoUsableBrowserError';

/* Configured executablePath first, then the installed browsers, then the bundled Chromium. */
function candidates(options) {
  const list = [];
  if (options.executablePath) {
    list.push({ name: 'Configured executablePath', path: options.executablePath, configured: true });
  }
  const expand = p => p.replace(/%([^%]+)%/g, (all, name) => process.env[name] || all);
  require('./browsers.json').forEach(browser => {
    const found = browser.paths.map(expand).find(p => fs.existsSync(p));
    if (found) list.push({ name: browser.name, path: path.normalize(found) });
  });
  try {
    const bundled = require('puppeteer-core').executablePath();
    if (bundled && fs.existsSync(bundled)) list.push({ name: 'Bundled Chromium', path: bundled });
  } catch (error) {
    // executablePath() throws when no Chromium has been downloaded
  }
  return list;
}

function readState(statePath) {
  let stored = {};
  if (fs.existsSync(statePath)) {
    try {
      stored = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    } catch (error) {
      throw new Error('Cannot read ' + statePath + ': ' + error.message + '. Fix or delete the file.');
    }
  }
  return {
    settings: Object.assign({}, DEFAULT_SETTINGS, stored.settings),
    selected: stored.selected || null,
    failed: stored.failed || []
  };
}

function writeState(statePath, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const temporary = statePath + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', 'utf-8');
  fs.renameSync(temporary, statePath);
}

/* Makes the next selection test again. */
function invalidate(statePath) {
  if (!fs.existsSync(statePath)) return;
  const state = readState(statePath);
  state.selected = null;
  writeState(statePath, state);
}

/*
 * request: { statePath, candidates, context: { extensionVersion, mermaidServer },
 *            selftest(candidate) -> { version }, force?, warn?, now? }
 */
async function selectBrowser(request) {
  const now = request.now || Date.now;
  const warn = request.warn || function () {};
  const state = readState(request.statePath);

  const fingerprint = candidate => Object.assign({
    path: candidate.path,
    exeModified: fs.existsSync(candidate.path) ? fs.statSync(candidate.path).mtime.toISOString() : ''
  }, request.context);
  const unchanged = (entry, candidate) =>
    Object.entries(fingerprint(candidate)).every(([key, value]) => entry[key] === value);
  const age = entry => now() - Date.parse(entry.testedAt);
  const recentFailure = candidate => state.failed.find(entry =>
    entry.path === candidate.path && unchanged(entry, candidate)
    && age(entry) < state.settings.retryFailedHours * HOUR);

  const selected = state.selected && request.candidates.find(c => c.path === state.selected.path);
  const configured = request.candidates.find(c => c.configured);
  if (!request.force && selected && unchanged(state.selected, selected)
      && age(state.selected) < state.settings.retestDays * 24 * HOUR
      && (!configured || configured.path === selected.path || recentFailure(configured))) {
    return selected;
  }

  const report = [];
  for (const candidate of request.candidates) {
    const known = !request.force && recentFailure(candidate);
    if (known) {
      report.push(candidate.name + ' (' + candidate.path + '): ' + known.reason);
      continue;
    }
    if (!fs.existsSync(candidate.path)) {
      report.push(candidate.name + ' (' + candidate.path + '): not found');
      if (candidate.configured) warn('markdown-pdf.executablePath was not found: ' + candidate.path);
      continue;
    }

    const entry = Object.assign({ name: candidate.name }, fingerprint(candidate),
      { testedAt: new Date(now()).toISOString() });
    try {
      const result = await request.selftest(candidate);
      entry.version = result.version;
    } catch (error) {
      if (error instanceof PdfReaderError) throw error;
      if (error instanceof ScriptUnavailableError) {
        if (selected && fs.existsSync(selected.path)) {
          warn('Browser self-test skipped, using ' + selected.name + ': ' + error.message);
          return selected;
        }
        throw error;
      }
      entry.reason = error.message;
      state.failed = state.failed.filter(f => f.path !== candidate.path).concat(entry);
      writeState(request.statePath, state);
      report.push(candidate.name + ' (' + candidate.path + '): ' + entry.reason);
      if (candidate.configured) {
        warn('markdown-pdf.executablePath failed the self-test, trying other browsers: ' + entry.reason);
      }
      continue;
    }
    state.selected = entry;
    state.failed = state.failed.filter(f => f.path !== candidate.path);
    writeState(request.statePath, state);
    return candidate;
  }

  state.selected = null;
  writeState(request.statePath, state);
  throw new NoUsableBrowserError('No browser passed the self-test.\n' + (report.join('\n') || 'No browser was found.'));
}

module.exports = { candidates, selectBrowser, invalidate, NoUsableBrowserError };
