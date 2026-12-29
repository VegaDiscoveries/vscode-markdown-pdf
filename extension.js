'use strict';
var vscode = require('vscode');
var path = require('path');
var fs = require('fs');
var { buildOptions } = require('./core/options');
var { convertDocument, stateFile } = require('./core/session');
var { writeLauncher } = require('./core/launcher');

function activate(context) {
  init();
  installLauncher(context);

  var commands = [
    vscode.commands.registerCommand('extension.markdown-pdf.settings', async function () { await markdownPdf('settings'); }),
    vscode.commands.registerCommand('extension.markdown-pdf.setup', async function () { await runSetupWizard(context); }),
    vscode.commands.registerCommand('extension.markdown-pdf.pdf', async function () { await markdownPdf('pdf'); }),
    vscode.commands.registerCommand('extension.markdown-pdf.html', async function () { await markdownPdf('html'); }),
    vscode.commands.registerCommand('extension.markdown-pdf.png', async function () { await markdownPdf('png'); }),
    vscode.commands.registerCommand('extension.markdown-pdf.jpeg', async function () { await markdownPdf('jpeg'); }),
    vscode.commands.registerCommand('extension.markdown-pdf.all', async function () { await markdownPdf('all'); }),
    vscode.commands.registerCommand('extension.markdown-pdf.pdf-timestamped', async function () { await markdownPdf('pdf', true); })
  ];
  commands.forEach(function (command) {
    context.subscriptions.push(command);
  });

  var isConvertOnSave = vscode.workspace.getConfiguration('markdown-pdf')['convertOnSave'];
  if (isConvertOnSave) {
    var disposable_onsave = vscode.workspace.onDidSaveTextDocument(function (document) { return markdownPdfOnSave(document); });
    context.subscriptions.push(disposable_onsave);
  }

  // Run setup wizard on first install (no prior flag stored)
  var hasSetup = context.globalState.get('markdown-pdf.setupComplete', false);
  if (!hasSetup) {
    runSetupWizard(context);
  }
}
exports.activate = activate;

async function runSetupWizard(context) {
  // Q1: Convert on save
  var convertOnSave = await vscode.window.showQuickPick(
    [{ label: 'Yes', value: true }, { label: 'No', value: false }],
    {
      placeHolder: 'Convert Markdown to PDF automatically on every file save?',
      ignoreFocusOut: true
    }
  );
  if (convertOnSave === undefined) return; // user cancelled

  // Q2: Output folder name
  var outputDirectory = await vscode.window.showInputBox({
    prompt: 'What folder should PDF files be saved in?',
    value: vscode.workspace.getConfiguration('markdown-pdf').get('outputDirectory') || 'MD-to-PDF',
    ignoreFocusOut: true
  });
  if (outputDirectory === undefined) return; // user cancelled

  // Q3: Relative to MD file location
  var relativePathFile = await vscode.window.showQuickPick(
    [{ label: 'Yes', value: true }, { label: 'No', value: false }],
    {
      placeHolder: 'Should the save folder path be relative to the Markdown file\'s location?',
      ignoreFocusOut: true
    }
  );
  if (relativePathFile === undefined) return; // user cancelled

  // Write all three to user (global) settings
  var config = vscode.workspace.getConfiguration('markdown-pdf');
  await config.update('convertOnSave', convertOnSave.value, vscode.ConfigurationTarget.Global);
  await config.update('outputDirectory', outputDirectory, vscode.ConfigurationTarget.Global);
  await config.update('outputDirectoryRelativePathFile', relativePathFile.value, vscode.ConfigurationTarget.Global);

  // Mark setup as complete so first-run wizard doesn't repeat
  await context.globalState.update('markdown-pdf.setupComplete', true);

  vscode.window.showInformationMessage(
    'Markdown PDF: Settings saved. ' +
    'Convert on save: ' + (convertOnSave.value ? 'On' : 'Off') + ', ' +
    'Output folder: "' + (outputDirectory || '(default)') + '", ' +
    'Relative path: ' + (relativePathFile.value ? 'Yes' : 'No') + '.'
  );
}

// this method is called when your extension is deactivated
function deactivate() {
}
exports.deactivate = deactivate;

/* The command line runs the installed copy, so a development host leaves the launcher alone. */
function installLauncher(context) {
  if (vscode.ExtensionMode && context.extensionMode === vscode.ExtensionMode.Development) return;
  try {
    writeLauncher(__dirname, path.dirname(stateFile()));
  } catch (error) {
    showErrorMessage('installLauncher()', error);
  }
}

/* The VS Code side of a conversion: settings in, notifications out. */
function exportFile(file, text, type, uri, suffix) {
  var config = vscode.workspace.getConfiguration('markdown-pdf', uri);
  var options = buildOptions(function (key) { return config.get(key); });
  options.debug = config.get('debug');

  // The first non-empty value, so that an explicitly cleared workspace setting falls back.
  var inspected = config.inspect('outputDirectory');
  var outputDirectory = [inspected.workspaceFolderValue, inspected.workspaceValue, inspected.globalValue]
    .find(function (v) { return v !== undefined && v !== ''; }) || '';
  var folder = vscode.workspace.getWorkspaceFolder(uri);

  var env = {
    outputDirectory: outputDirectory,
    workspaceRoot: folder && folder.uri.fsPath,
    markdownStyles: vscode.workspace.getConfiguration('markdown')['styles'],
    language: vscode.env.language,
    warn: function (message) { vscode.window.showWarningMessage('[Markdown PDF] ' + message); }
  };

  return vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: '[Markdown PDF]: Exporting (' + type + ') ...'
  }, async function () {
    var output = await convertDocument({ file: file, text: text, type: type, options: options, env: env, suffix: suffix });
    vscode.window.setStatusBarMessage('$(markdown) ' + output, options.StatusbarMessageTimeout);
  });
}

function configuredTypes() {
  var types = vscode.workspace.getConfiguration('markdown-pdf')['type'] || 'pdf';
  return Array.isArray(types) ? types : [types];
}

function timestampSuffix() {
  var now = new Date();
  return '_' + now.getFullYear()
    + [now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
      .map(function (n) { return ('0' + n).slice(-2); }).join('');
}

async function markdownPdf(option_type, addTimestamp) {
  try {
    var editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage('No active Editor!');
      return;
    }
    if (editor.document.languageId != 'markdown') {
      vscode.window.showWarningMessage('It is not a markdown mode!');
      return;
    }

    var uri = editor.document.uri;
    var mdfilename = uri.fsPath;
    if (!fs.existsSync(mdfilename)) {
      vscode.window.showWarningMessage(editor.document.isUntitled ? 'Please save the file!' : 'File name does not get!');
      return;
    }

    var types = option_type === 'settings' ? configuredTypes()
      : option_type === 'all' ? ['html', 'pdf', 'png', 'jpeg'] : [option_type];
    for (var type of types) {
      await exportFile(mdfilename, editor.document.getText(), type, uri,
        addTimestamp ? timestampSuffix() : '');
    }
  } catch (error) {
    showErrorMessage('markdownPdf()', error);
  }
}

function markdownPdfOnSave(document) {
  try {
    // Instruction files (.github/copilot-instructions.md, *.instructions.md) are assigned
    // a non-markdown language ID by VS Code's Copilot extension, which causes the languageId
    // check below to skip them. Convert them under a dated name.
    if (document && isInstructionFile(document.fileName)) {
      return markdownPdfFromInstructionFile(document);
    }
    var editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId != 'markdown') {
      return;
    }
    if (!isMarkdownPdfOnSaveExclude()) {
      return markdownPdf('settings');
    }
  } catch (error) {
    showErrorMessage('markdownPdfOnSave()', error);
  }
}

function isInstructionFile(filename) {
  var basename = path.basename(filename);
  return basename === 'copilot-instructions.md' || basename.endsWith('.instructions.md');
}

async function markdownPdfFromInstructionFile(document) {
  try {
    var source = document.fileName;
    var now = new Date();
    var stamp = now.getFullYear()
      + ('0' + (now.getMonth() + 1)).slice(-2)
      + ('0' + now.getDate()).slice(-2);
    // The dated name only decides what the output is called; no .md copy is written.
    var dated = path.join(path.dirname(source), path.basename(source, '.md') + '_' + stamp + '.md');
    for (var type of configuredTypes()) {
      await exportFile(dated, document.getText(), type, vscode.Uri.file(dated));
    }
  } catch (error) {
    showErrorMessage('markdownPdfFromInstructionFile()', error);
  }
}

function isMarkdownPdfOnSaveExclude() {
  try{
    var editor = vscode.window.activeTextEditor;
    var filename = path.basename(editor.document.fileName);
    var patterns = vscode.workspace.getConfiguration('markdown-pdf')['convertOnSaveExclude'] || '';
    var pattern;
    var i;
    if (patterns && Array.isArray(patterns) && patterns.length > 0) {
      for (i = 0; i < patterns.length; i++) {
        pattern = patterns[i];
        var re = new RegExp(pattern);
        if (re.test(filename)) {
          return true;
        }
      }
    }
    return false;
  } catch (error) {
    showErrorMessage('isMarkdownPdfOnSaveExclude()', error);
  }
}

function checkPuppeteerBinary() {
  try {
    // settings.json
    var executablePath = vscode.workspace.getConfiguration('markdown-pdf')['executablePath'] || ''
    if (isExistsPath(executablePath)) {
      return true;
    }

    // bundled Chromium
    const puppeteer = require('puppeteer-core');
    executablePath = puppeteer.executablePath();
    if (isExistsPath(executablePath)) {
      return true;
    } else {
      return false;
    }
  } catch (error) {
    // executablePath() throws on first install when Chromium is not yet present;
    // this is normal — installChromium() will handle the download.
    console.warn('checkPuppeteerBinary(): ' + error.message);
    return false;
  }
}

/*
 * puppeteer install.js
 * https://github.com/GoogleChrome/puppeteer/blob/master/install.js
 */
function installChromium() {
  try {
    vscode.window.showInformationMessage('[Markdown PDF] Installing Chromium ...');
    var statusbarmessage = vscode.window.setStatusBarMessage('$(markdown) Installing Chromium ...');

    // proxy setting
    setProxy();

    var StatusbarMessageTimeout = vscode.workspace.getConfiguration('markdown-pdf')['StatusbarMessageTimeout'];
    const puppeteer = require('puppeteer-core');
    const browserFetcher = puppeteer.createBrowserFetcher();
    const revision = require(path.join(__dirname, 'node_modules', 'puppeteer-core', 'package.json')).puppeteer.chromium_revision;
    const revisionInfo = browserFetcher.revisionInfo(revision);

    // download Chromium
    browserFetcher.download(revisionInfo.revision, onProgress)
      .then(() => browserFetcher.localRevisions())
      .then(onSuccess)
      .catch(onError);

    function onSuccess(localRevisions) {
      console.log('Chromium downloaded to ' + revisionInfo.folderPath);
      localRevisions = localRevisions.filter(revision => revision !== revisionInfo.revision);
      // Remove previous chromium revisions.
      const cleanupOldVersions = localRevisions.map(revision => browserFetcher.remove(revision));

      if (checkPuppeteerBinary()) {
        statusbarmessage.dispose();
        vscode.window.setStatusBarMessage('$(markdown) Chromium installation succeeded!', StatusbarMessageTimeout);
        vscode.window.showInformationMessage('[Markdown PDF] Chromium installation succeeded.');
        return Promise.all(cleanupOldVersions);
      }
    }

    function onError(error) {
      statusbarmessage.dispose();
      vscode.window.setStatusBarMessage('$(markdown) ERROR: Failed to download Chromium!', StatusbarMessageTimeout);
      showErrorMessage('Failed to download Chromium! \
        If you are behind a proxy, set the http.proxy option to settings.json and restart Visual Studio Code. \
        See https://github.com/yzane/vscode-markdown-pdf#install', error);
    }

    function onProgress(downloadedBytes, totalBytes) {
      var progress = parseInt(downloadedBytes / totalBytes * 100);
      vscode.window.setStatusBarMessage('$(markdown) Installing Chromium ' + progress + '%' , StatusbarMessageTimeout);
    }
  } catch (error) {
    showErrorMessage('installChromium()', error);
  }
}

function showErrorMessage(msg, error) {
  vscode.window.showErrorMessage('ERROR: ' + msg);
  console.log('ERROR: ' + msg);
  if (error) {
    vscode.window.showErrorMessage(error.toString());
    console.log(error);
  }
}

function setProxy() {
  var https_proxy = vscode.workspace.getConfiguration('http')['proxy'] || '';
  if (https_proxy) {
    process.env.HTTPS_PROXY = https_proxy;
    process.env.HTTP_PROXY = https_proxy;
  }
}

async function autoConfigureMacChrome() {
  if (process.platform !== 'darwin') {
    return;
  }
  var executablePath = vscode.workspace.getConfiguration('markdown-pdf')['executablePath'] || '';
  if (executablePath) {
    return;
  }
  var chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (!isExistsPath(chromePath)) {
    return;
  }
  var config = vscode.workspace.getConfiguration('markdown-pdf');
  await config.update('executablePath', chromePath, vscode.ConfigurationTarget.Global);
  var StatusbarMessageTimeout = vscode.workspace.getConfiguration('markdown-pdf')['StatusbarMessageTimeout'];
  vscode.window.setStatusBarMessage('$(markdown) Markdown PDF: Chrome found and configured automatically.', StatusbarMessageTimeout);
}

function isExistsPath(path) {
  return path.length !== 0 && fs.existsSync(path);
}

async function init() {
  try {
    await autoConfigureMacChrome();
    if (!checkPuppeteerBinary()) {
      installChromium();
    }
  } catch (error) {
    showErrorMessage('init()', error);
  }
}
