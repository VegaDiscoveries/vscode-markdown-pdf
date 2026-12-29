'use strict';
// One conversion as the extension and the CLI run it: choose a browser, convert, retest on failure.
const os = require('os');
const path = require('path');
const { convert, BrowserError } = require('./convert');
const { candidates, selectBrowser, invalidate } = require('./browser');
const { runSelftest } = require('./selftest');
const manifest = require('../package.json');

/* MDPDF_HOME moves the state file, which keeps tests away from the user's own. */
function stateFile(directory) {
  const base = directory || process.env.MDPDF_HOME || path.join(os.homedir(), '.vegadiscoveries', 'markdown-pdf');
  return path.join(base, 'browser-check.json');
}

/* request: the convert() request without browserPath, plus { stateDir?, force? } */
async function convertDocument(request) {
  if (request.type === 'html') return convert(request);

  const { options } = request;
  const statePath = stateFile(request.stateDir);
  const select = force => selectBrowser({
    statePath,
    force,
    candidates: candidates(options),
    context: { extensionVersion: manifest.version, mermaidServer: options.mermaidServer },
    selftest: candidate => runSelftest(candidate, options),
    warn: request.env && request.env.warn
  });
  const convertWith = browser => convert(Object.assign({}, request, { browserPath: browser.path }));

  const browser = await select(request.force);
  try {
    return await convertWith(browser);
  } catch (error) {
    if (!(error instanceof BrowserError)) throw error;
    invalidate(statePath);
    return convertWith(await select(false));
  }
}

module.exports = { convertDocument, stateFile };
