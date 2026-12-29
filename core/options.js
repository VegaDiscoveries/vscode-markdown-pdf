'use strict';
// The settings object the core works with, shaped like VS Code's configuration section
// (`margin.top` -> options.margin.top). Names and defaults come from package.json.
const manifest = require('../package.json');

const PREFIX = 'markdown-pdf.';
const PROPERTIES = manifest.contributes.configuration.properties;

/* get(key) returns the configured value for a key without the prefix, or undefined. */
function buildOptions(get) {
  const options = {};
  Object.keys(PROPERTIES).forEach(function (fullKey) {
    const key = fullKey.slice(PREFIX.length);
    const value = get(key);
    const parts = key.split('.');
    let target = options;
    parts.slice(0, -1).forEach(function (part) {
      target = target[part] = target[part] || {};
    });
    target[parts[parts.length - 1]] = value === undefined ? PROPERTIES[fullKey].default : value;
  });
  return options;
}

/* overrides is keyed like settings.json, without the prefix: { 'margin.top': '2cm' } */
function defaultOptions(overrides) {
  return buildOptions(key => (overrides || {})[key]);
}

module.exports = { PREFIX, buildOptions, defaultOptions };
