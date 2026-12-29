'use strict';
// Runs extension.js with a stand-in for the parts of the vscode API it calls.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { tempDir, write, modernBrowser } = require('./helpers');
const { defaultOptions } = require('../../core/options');

function load(t, settings, document) {
  const dir = tempDir(t);
  const previous = process.env.MDPDF_HOME;
  process.env.MDPDF_HOME = path.join(dir, 'home');
  const commands = {};
  const messages = [];
  const saved = [];
  const get = (values, key) => key.split('.').reduce((o, part) => o && o[part], values);
  // a configured browser keeps activation from downloading Chromium into node_modules
  const all = defaultOptions(Object.assign({ executablePath: modernBrowser() }, settings));
  const configuration = values => Object.assign({}, values, {
    get: key => get(values, key),
    inspect: key => ({ globalValue: get(values, key) }),
    update: async () => {}
  });
  const disposable = { dispose() {} };
  const vscode = {
    commands: { registerCommand: (name, run) => { commands[name] = run; return disposable; } },
    workspace: {
      getConfiguration: section => configuration(section === 'markdown-pdf' ? all : {}),
      getWorkspaceFolder: () => undefined,
      onDidSaveTextDocument: run => { saved.push(run); return disposable; }
    },
    window: {
      activeTextEditor: document && { document },
      setStatusBarMessage: m => { messages.push(['status', m]); return disposable; },
      showErrorMessage: m => messages.push(['error', m]),
      showWarningMessage: m => messages.push(['warning', m]),
      showInformationMessage: m => messages.push(['info', m]),
      withProgress: (options, work) => work()
    },
    env: { language: 'en' },
    ProgressLocation: { Notification: 15 },
    ConfigurationTarget: { Global: 1 },
    ExtensionMode: { Production: 1, Development: 2 },
    Uri: { file: p => ({ fsPath: p }) }
  };
  const original = Module._load;
  Module._load = function (request) {
    return request === 'vscode' ? vscode : original.apply(this, arguments);
  };
  const file = require.resolve('../../extension');
  delete require.cache[file];
  const extension = require(file);
  t.after(() => {
    Module._load = original;
    if (previous === undefined) delete process.env.MDPDF_HOME;
    else process.env.MDPDF_HOME = previous;
  });
  extension.activate({
    subscriptions: [], extensionMode: 1,
    globalState: { get: () => true, update: async () => {} }
  });
  return { dir, commands, messages, saved };
}

const documentFor = file => ({
  uri: { fsPath: file }, fileName: file, languageId: 'markdown', isUntitled: false,
  getText: () => fs.readFileSync(file, 'utf-8')
});

test('activation writes the CLI launcher', t => {
  const { dir } = load(t, {});
  const name = process.platform === 'win32' ? 'mdpdf.cmd' : 'mdpdf';
  assert.match(fs.readFileSync(path.join(dir, 'home', name), 'utf-8'), /cli\.js/);
});

test('the export command converts through the self-tested browser', async t => {
  const files = tempDir(t);
  const file = write(files, 'doc.md', '# Words\n');
  const { dir, commands, messages } = load(t, {}, documentFor(file));
  await commands['extension.markdown-pdf.pdf']();
  assert.ok(fs.existsSync(path.join(files, 'doc.pdf')), JSON.stringify(messages));
  assert.ok(fs.existsSync(path.join(dir, 'home', 'browser-check.json')));
});

test('a diagram that does not render is shown as an error', async t => {
  const file = write(tempDir(t), 'doc.md', '```mermaid\nnot a diagram ((\n```\n');
  const { commands, messages } = load(t, {}, documentFor(file));
  await commands['extension.markdown-pdf.pdf']();
  assert.ok(messages.some(([kind, m]) => kind === 'error' && /Diagram not rendered/.test(m)));
});

test('saving an instruction file writes a dated PDF and no .md copy', async t => {
  const files = tempDir(t);
  const file = write(files, 'copilot-instructions.md', '# Rules\n');
  const { saved } = load(t, { convertOnSave: true });
  await saved[0](documentFor(file));
  const made = fs.readdirSync(files).sort();
  assert.strictEqual(made.length, 2, made.join());
  assert.match(made.join(), /copilot-instructions_\d{8}\.pdf/);
});
