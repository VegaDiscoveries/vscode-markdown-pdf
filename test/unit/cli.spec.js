'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const { loadSettings } = require('../../core/settings');
const { writeLauncher } = require('../../core/launcher');
const { tempDir, write } = require('./helpers');

const ROOT = path.join(__dirname, '..', '..');

function cli(dir, args, userSettings, command) {
  const env = Object.assign({}, process.env, {
    MDPDF_HOME: path.join(dir, 'state'),
    MDPDF_USER_SETTINGS: write(dir, 'user/settings.json', userSettings || '{}'),
    NODE_OPTIONS: '--no-deprecation'
  });
  const run = command
    ? childProcess.spawnSync('"' + command + '" ' + args.map(a => '"' + a + '"').join(' '), { env, shell: true, encoding: 'utf-8' })
    : childProcess.spawnSync(process.execPath, [path.join(ROOT, 'cli.js')].concat(args), { env, encoding: 'utf-8' });
  return { code: run.status, out: run.stdout.trim(), err: run.stderr };
}

test('settings: defaults, then user, then the nearest workspace; comments allowed', t => {
  const dir = tempDir(t);
  const user = write(dir, 'user.json', '{ // mine\n "markdown-pdf.format": "Letter", "markdown-pdf.margin.top": "3cm",\n "markdown-pdf.outputDirectory": "from-user", }');
  write(dir, 'ws/.vscode/settings.json', '{ "markdown-pdf.margin.top": "4cm", "markdown-pdf.outputDirectory": "", "markdown.styles": ["a.css"] }');
  const file = write(dir, 'ws/sub/doc.md', '');
  const { options, env } = loadSettings(file, user);
  assert.strictEqual(options.format, 'Letter');
  assert.strictEqual(options.margin.top, '4cm');
  assert.strictEqual(options.margin.left, '1cm');
  assert.strictEqual(env.outputDirectory, 'from-user', 'an empty workspace value falls back');
  assert.strictEqual(env.workspaceRoot, path.join(dir, 'ws'));
  assert.deepStrictEqual(env.markdownStyles, ['a.css']);
});

test('settings: a file that cannot be parsed is an error naming it', t => {
  const dir = tempDir(t);
  const user = write(dir, 'broken-user.json', '{ "a": ');
  assert.throws(() => loadSettings(write(dir, 'doc.md', ''), user), /broken-user\.json/);
});

test('converts each file and prints only the PDF paths on stdout', t => {
  const dir = tempDir(t);
  const one = write(dir, 'one.md', '# one\n');
  const two = write(dir, 'two words.md', '# two\n');
  const result = cli(dir, [one, two], '{ "markdown-pdf.outputDirectory": "MD-to-PDF", "markdown-pdf.outputDirectoryRelativePathFile": true }');
  assert.strictEqual(result.code, 0, result.err);
  assert.deepStrictEqual(result.out.split(/\r?\n/),
    [path.join(dir, 'MD-to-PDF', 'one.pdf'), path.join(dir, 'MD-to-PDF', 'two words.pdf')]);
});

test('exit 1 when a conversion fails, after converting the others', t => {
  const dir = tempDir(t);
  const good = write(dir, 'good.md', '# ok\n');
  const result = cli(dir, [path.join(dir, 'absent.md'), good]);
  assert.strictEqual(result.code, 1);
  assert.match(result.err, /absent\.md/);
  assert.strictEqual(result.out, path.join(dir, 'good.pdf'));
});

test('exit 3 for bad usage', t => {
  const dir = tempDir(t);
  for (const args of [[], ['--nope', 'a.md'], [write(dir, 'a.txt', '')]]) {
    const result = cli(dir, args);
    assert.strictEqual(result.code, 3, args.join(' '));
    assert.match(result.err, /Usage/);
  }
});

test('exit 2 when no browser is usable', t => {
  const dir = tempDir(t);
  const file = write(dir, 'doc.md', '# x\n');
  // every candidate fails the self-test: no diagram script can run within one millisecond
  const result = cli(dir, [file], '{ "markdown-pdf.timeout": 1 }');
  assert.strictEqual(result.code, 2, result.err);
  assert.match(result.err, /No browser passed/);
});

test('the launcher runs the CLI of the extension folder it was written for', t => {
  const dir = tempDir(t);
  const bin = path.join(dir, 'bin folder');
  writeLauncher(ROOT, bin);
  const launcher = path.join(bin, process.platform === 'win32' ? 'mdpdf.cmd' : 'mdpdf');
  const before = fs.statSync(launcher).mtimeMs;
  writeLauncher(ROOT, bin);
  assert.strictEqual(fs.statSync(launcher).mtimeMs, before, 'unchanged content is not rewritten');
  const result = cli(dir, [write(dir, 'doc.md', '# x\n')], '{}', launcher);
  assert.strictEqual(result.code, 0, result.err);
});

function installedCli(t, extraEnv) {
  const dir = tempDir(t);
  const file = write(dir, 'doc.md', '# x\n');
  const run = childProcess.spawnSync(process.execPath,
    ['-r', path.join(__dirname, 'preload-installed.js'), path.join(ROOT, 'cli.js'), file], {
      encoding: 'utf-8',
      env: Object.assign({}, process.env, {
        MDPDF_HOME: path.join(dir, 'state'),
        MDPDF_USER_SETTINGS: write(dir, 'user.json', '{}'),
        NODE_OPTIONS: '--no-deprecation'
      }, extraEnv)
    });
  assert.strictEqual(run.status, 0, run.stderr);
  return { run, pdf: path.join(dir, 'doc.pdf') };
}

test('without the canvas package a self-testing run prints the path and no warnings', t => {
  const { run, pdf } = installedCli(t);
  assert.strictEqual(run.stdout.trim(), pdf);
  assert.doesNotMatch(run.stderr, /canvas|polyfill/i);
});

test('console output from a library goes to stderr, leaving stdout to the paths', t => {
  const { run, pdf } = installedCli(t, { MDPDF_TEST_NOISE: '1' });
  assert.strictEqual(run.stdout.trim(), pdf);
  assert.match(run.stderr, /library noise/);
});
