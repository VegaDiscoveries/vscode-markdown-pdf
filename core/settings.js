'use strict';
// The VS Code settings that apply to a file, read from disk for use outside VS Code.
const fs = require('fs');
const os = require('os');
const path = require('path');
const jsonc = require('jsonc-parser');
const { PREFIX, buildOptions } = require('./options');

/* MDPDF_USER_SETTINGS overrides the location, for tests and unusual installs. */
function userSettingsPath() {
  if (process.env.MDPDF_USER_SETTINGS) return process.env.MDPDF_USER_SETTINGS;
  const home = os.homedir();
  const base = process.platform === 'win32' ? process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
    : process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
      : path.join(home, '.config');
  return path.join(base, 'Code', 'User', 'settings.json');
}

function readSettings(file) {
  if (!fs.existsSync(file)) return {};
  const errors = [];
  const settings = jsonc.parse(fs.readFileSync(file, 'utf-8'), errors, { allowTrailingComma: true });
  if (errors.length) {
    throw new Error('Cannot parse ' + file + ': ' + jsonc.printParseErrorCode(errors[0].error)
      + ' at offset ' + errors[0].offset);
  }
  return settings || {};
}

/* The nearest folder at or above the file that has .vscode/settings.json. */
function findWorkspaceRoot(file) {
  let folder = path.dirname(path.resolve(file));
  while (!fs.existsSync(path.join(folder, '.vscode', 'settings.json'))) {
    const parent = path.dirname(folder);
    if (parent === folder) return undefined;
    folder = parent;
  }
  return folder;
}

/* Returns { options, env } as convert() takes them. */
function loadSettings(file, userSettings) {
  const user = readSettings(userSettings || userSettingsPath());
  const workspaceRoot = findWorkspaceRoot(file);
  const workspace = workspaceRoot ? readSettings(path.join(workspaceRoot, '.vscode', 'settings.json')) : {};
  const merged = Object.assign({}, user, workspace);
  const outputDirectory = PREFIX + 'outputDirectory';

  return {
    options: buildOptions(key => merged[PREFIX + key]),
    env: {
      workspaceRoot,
      // an explicitly emptied workspace value falls back to the user's
      outputDirectory: workspace[outputDirectory] || user[outputDirectory] || '',
      markdownStyles: merged['markdown.styles'] || []
    }
  };
}

module.exports = { loadSettings };
